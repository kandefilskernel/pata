import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, NotFoundException, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { paiementsLikelemba, remisesPot, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL, type TravailInfoLikelemba } from '../notifications/files.js';
import { position } from './calendrier-likelemba.js';
import { argent } from './devise.js';
import { jourLocal } from './etat-credit.js';
import { LikelembasService } from './likelembas.service.js';
import { potARemettre } from './remise-pot.js';

const remettreSchema = z
  .object({
    tour: z.number().int().min(1).max(30),
    beneficiaireId: z.uuid(),
    mode: z.enum(['mobile_money', 'especes']),
    operateur: z.enum(['mpesa', 'airtel', 'orange']).optional(),
    referenceTransaction: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9.-]{3,39}$/, 'Référence de transaction invalide')
      .optional(),
  })
  .superRefine((r, ctx) => {
    if (r.mode === 'mobile_money' && (!r.operateur || !r.referenceTransaction)) {
      ctx.addIssue({ code: 'custom', message: 'L’opérateur et la référence de la transaction sont obligatoires' });
    }
    if (r.mode === 'especes' && (r.referenceTransaction || r.operateur)) {
      ctx.addIssue({ code: 'custom', message: 'Pas de référence Mobile Money pour des espèces' });
    }
  });
const confirmationSchema = z.object({ recu: z.boolean(), motif: z.string().trim().max(300).optional() });

function estDoublon(e: unknown): boolean {
  const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
  return code === '23505';
}

/**
 * Remise du pot, sans conservation de fonds : l'organisatrice remet au bénéficiaire ce qu'elle a collecté et le
 * déclare avec sa preuve ; le bénéficiaire confirme « J'ai reçu mon pot ». Tant qu'il n'a pas confirmé, le tour n'est
 * pas clos ; après, le groupe continue avec le tour suivant.
 */
@Controller('likelembas')
export class RemisesLikelembaController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly likelembas: LikelembasService,
  ) {}

  @Post(':id/remises')
  async remettre(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: remettreSchema }) body: z.infer<typeof remettreSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    const tours = await this.likelembas.tours(id);
    if (body.tour > tours.nombre) throw new BadRequestException(`Il y a seulement ${tours.nombre} tours`);
    const pos = position(likelemba.debut, likelemba.frequence, tours.nombre, jourLocal());
    if (!pos.terminee && body.tour > pos.tour) throw new BadRequestException('Ce tour n’a pas encore commencé');
    const beneficiaires = tours.qui(body.tour);
    if (!beneficiaires.includes(body.beneficiaireId)) throw new BadRequestException('Cette personne ne reçoit pas à ce tour');
    if (body.beneficiaireId === moi.id) throw new BadRequestException('C’est votre pot : rien à vous remettre');

    const paiements = await this.db
      .select({ receveurId: paiementsLikelemba.receveurId, montant: paiementsLikelemba.montant, statut: paiementsLikelemba.statut })
      .from(paiementsLikelemba)
      .where(and(eq(paiementsLikelemba.likelembaId, id), eq(paiementsLikelemba.tour, body.tour)));
    const du = potARemettre({ beneficiaires, organisatriceId: moi.id, paiements }).get(body.beneficiaireId);
    if (!du) throw new BadRequestException('Rien à remettre : aucune cotisation validée n’est chez vous pour ce tour');

    if (body.referenceTransaction) {
      // Une même preuve ne sert qu'une fois : ni pour une cotisation, ni pour une autre remise.
      const [reutilisee] = await this.db
        .select({ id: paiementsLikelemba.id })
        .from(paiementsLikelemba)
        .where(eq(paiementsLikelemba.referenceTransaction, body.referenceTransaction));
      if (reutilisee) throw new ConflictException('Cette preuve de paiement a déjà été utilisée');
    }

    const valeurs = {
      remetteurId: moi.id,
      montant: du,
      devise: likelemba.devise,
      mode: body.mode,
      operateur: body.operateur ?? null,
      referenceTransaction: body.referenceTransaction ?? null,
      statut: 'declaree' as const,
      motifLitige: null,
      recueLe: null,
    };
    let remiseId: string;
    try {
      remiseId = await this.db.transaction(async (tx) => {
        const [existante] = await tx
          .select()
          .from(remisesPot)
          .where(and(eq(remisesPot.likelembaId, id), eq(remisesPot.tour, body.tour), eq(remisesPot.beneficiaireId, body.beneficiaireId)));
        if (existante?.statut === 'recue') throw new ConflictException('Ce pot est déjà remis et confirmé');
        if (existante?.statut === 'declaree') throw new ConflictException('Un pot est déjà en attente de confirmation');
        // Après un « Je n'ai pas reçu », on peut redéclarer, mais pas avec la preuve que le bénéficiaire vient de refuser.
        if (existante?.referenceTransaction && existante.referenceTransaction === body.referenceTransaction) {
          throw new ConflictException('Cette preuve de paiement a déjà été utilisée');
        }
        const [ligne] = existante
          ? await tx.update(remisesPot).set(valeurs).where(eq(remisesPot.id, existante.id)).returning({ id: remisesPot.id })
          : await tx
              .insert(remisesPot)
              .values({ likelembaId: id, tour: body.tour, beneficiaireId: body.beneficiaireId, ...valeurs })
              .returning({ id: remisesPot.id });
        return ligne.id;
      });
    } catch (e) {
      if (estDoublon(e)) throw new ConflictException('Cette preuve de paiement a déjà été utilisée');
      throw e;
    }

    await this.prevenir({
      cle: `remise-pot-${remiseId}-declaree-${Date.now()}`,
      likelembaId: id,
      vendeurIds: [body.beneficiaireId],
      titre: `Tontine « ${likelemba.nom} »`,
      corps:
        body.mode === 'mobile_money'
          ? `${moi.nom} dit vous avoir envoyé votre pot : ${argent(du, likelemba.devise)} (réf. ${body.referenceTransaction}). Vérifiez votre SMS et confirmez.`
          : `${moi.nom} dit vous avoir remis votre pot en espèces : ${argent(du, likelemba.devise)}. Confirmez si c’est vrai.`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** Le bénéficiaire : « J'ai reçu mon pot » (tour clos) ou « Je n'ai pas reçu ». Il peut changer d'avis après un refus. */
  @Post('remises/:rid/confirmation')
  async confirmer(
    @CurrentUser() moi: Vendeur,
    @Param('rid', { schema: z.uuid() }) rid: string,
    @Body({ schema: confirmationSchema }) body: z.infer<typeof confirmationSchema>,
  ) {
    const [remise] = await this.db.select().from(remisesPot).where(eq(remisesPot.id, rid));
    if (!remise) throw new NotFoundException('Remise introuvable');
    if (remise.beneficiaireId !== moi.id) throw new ForbiddenException('Seul le bénéficiaire confirme cette remise');
    const cible = body.recu ? 'recue' : 'contestee';
    if (remise.statut !== cible) {
      const revient = body.recu && remise.statut === 'contestee';
      if (remise.statut !== 'declaree' && !revient) throw new ConflictException('Cette remise est déjà traitée');
      const [change] = await this.db
        .update(remisesPot)
        .set({
          statut: cible,
          recueLe: body.recu ? new Date() : null,
          motifLitige: body.recu ? null : body.motif || 'Le bénéficiaire dit ne pas avoir reçu son pot',
        })
        .where(and(eq(remisesPot.id, rid), eq(remisesPot.statut, remise.statut)))
        .returning({ id: remisesPot.id });
      if (!change) throw new ConflictException('Cette remise vient d’être traitée : rechargez');
      const likelemba = await this.likelembas.charger(remise.likelembaId);
      const somme = argent(remise.montant, remise.devise);
      await this.prevenir({
        cle: `remise-pot-${rid}-${cible}-${Date.now()}`,
        likelembaId: remise.likelembaId,
        vendeurIds: [remise.remetteurId],
        titre: `Tontine « ${likelemba.nom} »`,
        corps: body.recu
          ? `${moi.nom} a confirmé avoir reçu son pot (${somme}). Le tour ${remise.tour} est clos.`
          : `${moi.nom} dit ne pas avoir reçu son pot (${somme}). Vérifiez et redéclarez avec la bonne preuve.`,
      });
    }
    return (await this.likelembas.details(moi, [remise.likelembaId]))[0];
  }

  private async prevenir({ cle, ...travail }: TravailInfoLikelemba & { cle: string }): Promise<void> {
    await this.file.add(MESSAGE.infoLikelemba, travail, { ...OPTIONS_TRAVAIL, jobId: cle });
  }
}
