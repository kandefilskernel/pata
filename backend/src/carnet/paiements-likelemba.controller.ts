import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, count, eq, gte, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  cotisations,
  paiementsLikelemba,
  type PaiementLikelemba,
  type Vendeur,
} from '../db/schema.js';
import {
  FILE_DIFFUSION,
  MESSAGE,
  OPTIONS_TRAVAIL,
} from '../notifications/files.js';
import { argent } from './devise.js';
import { cotisationDe } from './likelemba-regles.js';
import { codeConcorde } from './code-especes.js';
import { LikelembasService } from './likelembas.service.js';

/** Après 5 codes espèces faux en 24 h, le code n'est plus vérifié : le receveur confirme à la main. */
const CODES_FAUX_MAX = 5;
const JOUR_MS = 24 * 3600_000;

const declarerSchema = z
  .object({
    id: z.uuid(), // créé par le téléphone (déclaré même sans réseau, renvoi sans doublon)
    tour: z.number().int().min(1).max(30),
    receveurId: z.uuid(),
    mode: z.enum(['mobile_money', 'especes']),
    montant: z.number().int().positive(),
    devise: z.enum(['CDF', 'USD']),
    operateur: z.enum(['mpesa', 'airtel', 'orange']).optional(),
    referenceTransaction: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9.-]{3,39}$/, 'Référence de transaction invalide')
      .optional(),
    smsBrutHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    code: z
      .string()
      .regex(/^(\d{4}|\d{8})$/)
      .optional(),
    // Heure du téléphone au moment de la déclaration, même si elle arrive plus tard.
    dateDeclarationLocal: z.iso.datetime({ offset: true }),
  })
  .superRefine((p, ctx) => {
    if (
      p.mode === 'mobile_money' &&
      (!p.operateur || !p.referenceTransaction)
    ) {
      ctx.addIssue({
        code: 'custom',
        message:
          'L’opérateur et la référence de la transaction sont obligatoires',
      });
    }
    if (
      p.mode === 'especes' &&
      (p.referenceTransaction || p.smsBrutHash || p.operateur)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Pas de référence Mobile Money pour des espèces',
      });
    }
  });

const confirmationSchema = z.object({
  recu: z.boolean(),
  motif: z.string().trim().max(300).optional(),
});
const arbitrageSchema = z.object({
  valider: z.boolean(),
  motif: z.string().trim().max(300).optional(),
});

function estDoublon(e: unknown): boolean {
  const code =
    (e as { code?: string; cause?: { code?: string } })?.code ??
    (e as { cause?: { code?: string } })?.cause?.code;
  return code === '23505';
}

/**
 * Paiements de likelemba en double validation, sans conservation de fonds : l'argent va directement
 * du cotisant au receveur (Mobile Money ou espèces). Pata garde la preuve et l'accord des deux.
 *
 * Mobile Money : le cotisant déclare (référence de transaction, empreinte du SMS) → « déclaré » ;
 * le receveur vérifie son propre SMS et confirme → « validé », reçu horodaté.
 * Espèces : le receveur montre un QR ou dit un code à 4 chiffres calculé sur son téléphone (même
 * hors-ligne) ; s'il concorde, le paiement est validé tout de suite.
 */
@Controller('likelembas')
export class PaiementsLikelembaController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly likelembas: LikelembasService,
  ) {}

  @Post(':id/paiements')
  async declarer(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: declarerSchema }) body: z.infer<typeof declarerSchema>,
  ) {
    const [existant] = await this.db
      .select()
      .from(paiementsLikelemba)
      .where(eq(paiementsLikelemba.id, body.id));
    if (existant) {
      // Renvoi de la file hors-ligne : déjà enregistré.
      if (existant.payeurId !== moi.id || existant.likelembaId !== id)
        throw new ConflictException('Identifiant déjà utilisé');
      return (await this.likelembas.details(moi, [id]))[0];
    }

    const likelemba = await this.likelembas.charger(id);
    const membres = await this.likelembas.membres(id, moi);
    const moiMembre = membres.find((m) => m.vendeurId === moi.id)!;
    if (likelemba.regles && !moiMembre.reglesAccepteesLe) {
      throw new ForbiddenException('Acceptez d’abord les règles du groupe');
    }
    const tours = await this.likelembas.tours(id);
    if (body.tour > tours.nombre)
      throw new BadRequestException(`Il y a seulement ${tours.nombre} tours`);
    const beneficiaires = tours.qui(body.tour);
    if (beneficiaires.includes(moi.id))
      throw new BadRequestException(
        'C’est votre tour : vous ne cotisez pas pour vous-même',
      );
    // Le groupe n'avance pas tant que le pot d'un tour précédent n'est pas remis et confirmé par son bénéficiaire.
    const enAttente = await this.likelembas.potEnAttente(id, likelemba.createurId, body.tour);
    if (enAttente) {
      throw new ConflictException(
        `Le pot du tour ${enAttente.tour} n’est pas encore confirmé par ${enAttente.nom ?? 'son bénéficiaire'} : on attend avant de continuer`,
      );
    }
    const receveur = membres.find((m) => m.vendeurId === body.receveurId);
    // Tour partagé (deux demi-parts) : on paie l'organisatrice, qui remet la moitié à chacune.
    // Si c'est l'organisatrice qui paie, elle paie l'une des deux.
    const partage = beneficiaires.length > 1;
    const accepte = partage
      ? moi.id === likelemba.createurId
        ? beneficiaires
        : [likelemba.createurId]
      : [...beneficiaires, likelemba.createurId];
    if (!receveur || !accepte.includes(receveur.vendeurId)) {
      throw new BadRequestException(
        partage
          ? 'Ce tour est partagé : payez l’organisatrice, elle remet la moitié à chacune'
          : 'Payez le bénéficiaire du tour ou l’organisatrice',
      );
    }
    if (receveur.vendeurId === moi.id)
      throw new BadRequestException('Vous ne pouvez pas vous payer vous-même');
    // Ma cotisation : celle du groupe × ma part (moitié, une fois, deux fois).
    const attendu = cotisationDe(likelemba.montant, moiMembre.demiParts);
    if (body.devise !== likelemba.devise || body.montant !== attendu) {
      throw new BadRequestException(
        `Le montant doit être exactement votre cotisation : ${argent(attendu, likelemba.devise)}`,
      );
    }

    const declareLe = new Date(body.dateDeclarationLocal);
    const maintenant = Date.now();
    if (
      declareLe.getTime() > maintenant + 10 * 60_000 ||
      declareLe.getTime() < maintenant - 60 * JOUR_MS
    ) {
      throw new BadRequestException(
        'Date de déclaration invalide : vérifiez l’heure du téléphone',
      );
    }

    const [deja] = await this.db
      .select({ tour: cotisations.tour })
      .from(cotisations)
      .where(
        and(
          eq(cotisations.likelembaId, id),
          eq(cotisations.tour, body.tour),
          eq(cotisations.vendeurId, moi.id),
        ),
      );
    if (deja) throw new ConflictException('Vous avez déjà cotisé pour ce tour');
    const [enCours] = await this.db
      .select({ id: paiementsLikelemba.id })
      .from(paiementsLikelemba)
      .where(
        and(
          eq(paiementsLikelemba.likelembaId, id),
          eq(paiementsLikelemba.tour, body.tour),
          eq(paiementsLikelemba.payeurId, moi.id),
          inArray(paiementsLikelemba.statut, ['declare', 'conteste']),
        ),
      );
    if (enCours)
      throw new ConflictException(
        'Un paiement est déjà en attente pour ce tour',
      );

    // Une même preuve ne sert qu'une fois, dans n'importe quelle likelemba.
    if (body.referenceTransaction || body.smsBrutHash) {
      const [reutilisee] = await this.db
        .select({ id: paiementsLikelemba.id })
        .from(paiementsLikelemba)
        .where(
          or(
            body.referenceTransaction
              ? eq(
                  paiementsLikelemba.referenceTransaction,
                  body.referenceTransaction,
                )
              : undefined,
            body.smsBrutHash
              ? eq(paiementsLikelemba.smsBrutHash, body.smsBrutHash)
              : undefined,
          ),
        );
      if (reutilisee)
        throw new ConflictException(
          'Cette preuve de paiement a déjà été utilisée',
        );
    }

    let valide = false;
    let codeEchoue = false;
    if (body.mode === 'especes' && body.code) {
      const [{ n }] = await this.db
        .select({ n: count() })
        .from(paiementsLikelemba)
        .where(
          and(
            eq(paiementsLikelemba.payeurId, moi.id),
            eq(paiementsLikelemba.codeEchoue, true),
            gte(paiementsLikelemba.creeLe, new Date(maintenant - JOUR_MS)),
          ),
        );
      valide =
        n < CODES_FAUX_MAX &&
        codeConcorde(
          body.code,
          receveur.cleConfirmation,
          id,
          body.tour,
          moi.id,
          declareLe,
        );
      codeEchoue = !valide;
    }

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(paiementsLikelemba).values({
          id: body.id,
          likelembaId: id,
          tour: body.tour,
          payeurId: moi.id,
          receveurId: receveur.vendeurId,
          montant: body.montant,
          devise: body.devise,
          mode: body.mode,
          operateur: body.operateur ?? null,
          referenceTransaction: body.referenceTransaction ?? null,
          smsBrutHash: body.smsBrutHash ?? null,
          statut: valide ? 'valide' : 'declare',
          codeEchoue,
          dateDeclarationLocal: declareLe,
          valideLe: valide ? new Date() : null,
        });
        if (valide) {
          await tx
            .insert(cotisations)
            .values({ likelembaId: id, tour: body.tour, vendeurId: moi.id })
            .onConflictDoNothing();
        }
      });
    } catch (e) {
      if (!estDoublon(e)) throw e;
      const [meme] = await this.db
        .select()
        .from(paiementsLikelemba)
        .where(eq(paiementsLikelemba.id, body.id));
      if (meme?.payeurId === moi.id)
        return (await this.likelembas.details(moi, [id]))[0]; // envoyé deux fois en même temps
      throw new ConflictException(
        'Cette preuve de paiement a déjà été utilisée',
      );
    }
    await this.prevenir(body.id, valide ? 'valide' : 'declare');
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /**
   * Le receveur a vérifié son SMS (ou compté les billets) : « J'ai reçu » ou « Je n'ai pas reçu ».
   * Après « Je n'ai pas reçu », il peut encore dire « Finalement, j'ai reçu ».
   */
  @Post('paiements/:pid/confirmation')
  async confirmer(
    @CurrentUser() moi: Vendeur,
    @Param('pid', { schema: z.uuid() }) pid: string,
    @Body({ schema: confirmationSchema })
    body: z.infer<typeof confirmationSchema>,
  ) {
    const paiement = await this.paiement(pid);
    if (paiement.receveurId !== moi.id)
      throw new ForbiddenException('Seul le receveur confirme ce paiement');
    const cible = body.recu ? 'valide' : 'conteste';
    if (paiement.statut !== cible) {
      // Le receveur peut revenir sur « Je n'ai pas reçu » (l'argent est arrivé en retard) : c'est aussi
      // la seule sortie d'un litige sur un paiement de l'organisatrice, qui ne tranche pas pour elle-même.
      const revient = body.recu && paiement.statut === 'conteste';
      if (paiement.statut !== 'declare' && !revient)
        throw new ConflictException('Ce paiement est déjà traité');
      const change = await this.trancher(
        paiement,
        cible,
        body.recu ? null : body.motif || 'Le receveur dit ne pas avoir reçu',
      );
      if (change) await this.prevenir(pid, cible);
    }
    return (await this.likelembas.details(moi, [paiement.likelembaId]))[0];
  }

  /** Litige : l'organisatrice tranche après avoir entendu les deux (preuves, SMS, témoins). */
  @Post('paiements/:pid/arbitrage')
  async arbitrer(
    @CurrentUser() moi: Vendeur,
    @Param('pid', { schema: z.uuid() }) pid: string,
    @Body({ schema: arbitrageSchema }) body: z.infer<typeof arbitrageSchema>,
  ) {
    const paiement = await this.paiement(pid);
    await this.likelembas.organisee(paiement.likelembaId, moi);
    if (paiement.payeurId === moi.id)
      throw new ForbiddenException(
        'Vous ne pouvez pas trancher votre propre paiement',
      );
    if (paiement.statut !== 'declare' && paiement.statut !== 'conteste')
      throw new ConflictException('Ce paiement est déjà traité');
    const cible = body.valider ? 'valide' : 'rejete';
    const change = await this.trancher(
      paiement,
      cible,
      body.motif || paiement.motifLitige,
    );
    if (change) await this.prevenir(pid, cible);
    return (await this.likelembas.details(moi, [paiement.likelembaId]))[0];
  }

  private async paiement(pid: string): Promise<PaiementLikelemba> {
    const [paiement] = await this.db
      .select()
      .from(paiementsLikelemba)
      .where(eq(paiementsLikelemba.id, pid));
    if (!paiement) throw new NotFoundException('Paiement introuvable');
    return paiement;
  }

  /** Change le statut seulement s'il n'a pas bougé entre-temps ; validé → la cotisation est notée. */
  private async trancher(
    paiement: PaiementLikelemba,
    cible: 'valide' | 'conteste' | 'rejete',
    motif: string | null,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [change] = await tx
        .update(paiementsLikelemba)
        .set({
          statut: cible,
          motifLitige: motif,
          valideLe: cible === 'valide' ? new Date() : null,
        })
        .where(
          and(
            eq(paiementsLikelemba.id, paiement.id),
            eq(paiementsLikelemba.statut, paiement.statut),
          ),
        )
        .returning({ id: paiementsLikelemba.id });
      if (!change)
        throw new ConflictException(
          'Ce paiement vient d’être traité : rechargez',
        );
      if (cible === 'valide') {
        await tx
          .insert(cotisations)
          .values({
            likelembaId: paiement.likelembaId,
            tour: paiement.tour,
            vendeurId: paiement.payeurId,
          })
          .onConflictDoNothing();
      }
      return true;
    });
  }

  private async prevenir(paiementId: string, statut: string): Promise<void> {
    await this.file.add(
      MESSAGE.paiementLikelemba,
      { paiementId },
      {
        ...OPTIONS_TRAVAIL,
        jobId: `paiement-likelemba-${paiementId}-${statut}`,
      },
    );
  }
}
