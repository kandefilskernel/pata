import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Put,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  cotisations,
  echangesTour,
  likelembas,
  membresLikelemba,
  remplacementsLikelemba,
  sortiesCaisseSociale,
  vendeurs,
  type Likelemba,
  type Vendeur,
} from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL, type TravailInfoLikelemba } from '../notifications/files.js';
import { argent } from './devise.js';
import { position } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';
import { tirerOrdre } from './likelemba-regles.js';
import { LikelembasService } from './likelembas.service.js';

const MEMBRES_MAX = 30;

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone (renvoi sans doublon)
  nom: z.string().trim().min(1).max(60),
  montant: z.number().int().positive().max(100_000_000),
  devise: z.enum(['CDF', 'USD']).default('CDF'),
  // Règles du groupe : chaque membre les accepte avant de pouvoir déclarer un paiement.
  regles: z.string().trim().max(2000).optional(),
  frequence: z.enum(['jour', 'semaine', 'mois']),
  debut: z.iso.date(),
  // Tous les membres, moi compris, dans l'ordre où ils reçoivent.
  membres: z.array(z.uuid()).min(2).max(MEMBRES_MAX),
  // Le serveur tire l'ordre au sort : l'ordre envoyé ne compte plus.
  tirage: z.boolean().default(false),
  amendeParJour: z.number().int().positive().max(100_000_000).nullable().optional(),
  caisseSociale: z.number().int().positive().max(100_000_000).nullable().optional(),
  // Nouveau cycle d'une likelemba terminée que j'organisais.
  precedenteId: z.uuid().optional(),
});
const echangeSchema = z.object({
  avecId: z.uuid(),
  motif: z.string().trim().max(200).optional(),
});
const reponseEchangeSchema = z.object({ accepte: z.boolean() });
const remplacerSchema = z.object({ sortantId: z.uuid(), remplacanteId: z.uuid() });
const sortieSchema = z.object({
  beneficiaireId: z.uuid(),
  montant: z.number().int().positive().max(100_000_000),
  motif: z.string().trim().min(1).max(200),
});
const moiSchema = z.object({
  operateur: z.enum(['mpesa', 'airtel', 'orange']).nullable().optional(),
  numeroMobile: z
    .string()
    .trim()
    .regex(/^\+?\d{9,15}$/, 'Numéro invalide')
    .nullable()
    .optional(),
  accepteRegles: z.literal(true).optional(),
});
const cotisationSchema = z.object({
  vendeurId: z.uuid(),
  tour: z.number().int().min(1).max(MEMBRES_MAX),
  paye: z.boolean(), // false : corriger une erreur
});

/**
 * Likelemba (tontine), ajout du 4 décembre 2026. L'organisatrice crée le groupe avec des collègues
 * de son marché et note qui a cotisé ; chaque membre voit où en est le tour et qui reçoit.
 * L'argent passe de main en main ou par Mobile Money : Pata ne le touche jamais (voir paiements-likelemba.controller).
 */
@Controller('likelembas')
export class LikelembasController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly likelembas: LikelembasService,
  ) {}

  /** Les likelembas dont je suis membre. */
  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const ids = await this.db
      .select({ id: membresLikelemba.likelembaId })
      .from(membresLikelemba)
      .where(eq(membresLikelemba.vendeurId, moi.id));
    return this.likelembas.details(moi, ids.map((l) => l.id));
  }

  @Post()
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (!moi.reseauActif || !moi.marcheId) throw new ForbiddenException('Activez le réseau pour créer une likelemba');
    if (new Set(body.membres).size !== body.membres.length) throw new BadRequestException('Un membre est en double');
    if (!body.membres.includes(moi.id)) throw new BadRequestException('Vous devez faire partie de la likelemba');
    if (body.debut < jourLocal()) throw new BadRequestException('Le premier tour est déjà passé');
    const autres = body.membres.filter((id) => id !== moi.id);
    const trouves = await this.db
      .select({ id: vendeurs.id })
      .from(vendeurs)
      .where(
        and(
          inArray(vendeurs.id, autres),
          eq(vendeurs.marcheId, moi.marcheId),
          eq(vendeurs.reseauActif, true),
          eq(vendeurs.suspendu, false),
        ),
      );
    if (trouves.length !== autres.length) throw new NotFoundException('Un collègue est introuvable dans votre réseau');

    let cycle = 1;
    if (body.precedenteId) {
      const precedente = await this.likelembas.organisee(body.precedenteId, moi);
      const membresAvant = await this.db
        .select({ id: membresLikelemba.vendeurId })
        .from(membresLikelemba)
        .where(eq(membresLikelemba.likelembaId, precedente.id));
      if (!position(precedente.debut, precedente.frequence, membresAvant.length, jourLocal()).terminee) {
        throw new BadRequestException('Le cycle d’avant n’est pas fini');
      }
      cycle = precedente.cycle + 1;
    }
    const ordre = body.tirage ? tirerOrdre(body.membres) : body.membres;

    const cree = await this.db.transaction(async (tx) => {
      const [ligne] = await tx
        .insert(likelembas)
        .values({
          id: body.id,
          nom: body.nom,
          createurId: moi.id,
          montant: body.montant,
          devise: body.devise,
          regles: body.regles || null,
          frequence: body.frequence,
          debut: body.debut,
          ordreTire: body.tirage,
          amendeParJour: body.amendeParJour ?? null,
          caisseSociale: body.caisseSociale ?? null,
          precedenteId: body.precedenteId ?? null,
          cycle,
        })
        .onConflictDoNothing({ target: likelembas.id })
        .returning({ id: likelembas.id });
      if (!ligne) return false; // renvoi : déjà créée
      await tx
        .insert(membresLikelemba)
        .values(
          ordre.map((vendeurId, i) => ({
            likelembaId: body.id,
            vendeurId,
            ordre: i + 1,
            // L'organisatrice a écrit les règles : elle les accepte en créant le groupe.
            reglesAccepteesLe: vendeurId === moi.id ? new Date() : null,
          })),
        );
      return true;
    });
    const [likelemba] = await this.db.select().from(likelembas).where(eq(likelembas.id, body.id));
    if (likelemba.createurId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');
    if (cree) {
      await this.file.add(MESSAGE.likelemba, { likelembaId: body.id }, { ...OPTIONS_TRAVAIL, jobId: `likelemba-${body.id}` });
    }
    return (await this.likelembas.details(moi, [body.id]))[0];
  }

  /** Mon numéro pour recevoir (Mobile Money), et « J'accepte les règles du groupe ». */
  @Put(':id/moi')
  async modifierMoi(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: moiSchema }) body: z.infer<typeof moiSchema>,
  ) {
    await this.likelembas.membres(id, moi);
    const changements: Partial<typeof membresLikelemba.$inferInsert> = {};
    if (body.operateur !== undefined) changements.operateur = body.operateur;
    if (body.numeroMobile !== undefined) changements.numeroMobile = body.numeroMobile;
    if (Object.keys(changements).length > 0) {
      await this.db
        .update(membresLikelemba)
        .set(changements)
        .where(and(eq(membresLikelemba.likelembaId, id), eq(membresLikelemba.vendeurId, moi.id)));
    }
    if (body.accepteRegles) {
      // Garde la première date d'acceptation.
      await this.db
        .update(membresLikelemba)
        .set({ reglesAccepteesLe: new Date() })
        .where(
          and(
            eq(membresLikelemba.likelembaId, id),
            eq(membresLikelemba.vendeurId, moi.id),
            isNull(membresLikelemba.reglesAccepteesLe),
          ),
        );
    }
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** L'organisatrice note qu'un membre a cotisé pour un tour (ou corrige). */
  @Put(':id/cotisations')
  async cotiser(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: cotisationSchema }) body: z.infer<typeof cotisationSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    const membres = await this.db.select().from(membresLikelemba).where(eq(membresLikelemba.likelembaId, id));
    if (!membres.some((m) => m.vendeurId === body.vendeurId)) throw new NotFoundException('Ce vendeur n’est pas membre');
    if (body.tour > membres.length) throw new BadRequestException(`Il y a seulement ${membres.length} tours`);
    if (body.paye) {
      await this.db
        .insert(cotisations)
        .values({ likelembaId: id, tour: body.tour, vendeurId: body.vendeurId })
        .onConflictDoNothing();
    } else {
      await this.db
        .delete(cotisations)
        .where(and(eq(cotisations.likelembaId, id), eq(cotisations.tour, body.tour), eq(cotisations.vendeurId, body.vendeurId)));
    }
    return (await this.likelembas.details(moi, [likelemba.id]))[0];
  }

  /** Je demande à un autre membre d'échanger nos tours (aucun des deux n'a encore reçu). */
  @Post(':id/echanges')
  async demanderEchange(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: echangeSchema }) body: z.infer<typeof echangeSchema>,
  ) {
    const likelemba = await this.likelembas.charger(id);
    const membres = await this.likelembas.membres(id, moi);
    if (body.avecId === moi.id) throw new BadRequestException('Choisissez un autre membre');
    const autre = membres.find((m) => m.vendeurId === body.avecId);
    if (!autre) throw new NotFoundException('Ce vendeur n’est pas membre');
    const mien = membres.find((m) => m.vendeurId === moi.id)!;
    const tour = position(likelemba.debut, likelemba.frequence, membres.length, jourLocal()).tour;
    if (mien.ordre <= tour || autre.ordre <= tour) {
      throw new BadRequestException('On ne peut échanger que des tours qui ne sont pas encore passés');
    }
    const [enAttente] = await this.db
      .select({ id: echangesTour.id })
      .from(echangesTour)
      .where(
        and(
          eq(echangesTour.likelembaId, id),
          eq(echangesTour.statut, 'en_attente'),
          or(
            inArray(echangesTour.demandeurId, [moi.id, body.avecId]),
            inArray(echangesTour.autreId, [moi.id, body.avecId]),
          ),
        ),
      );
    if (enAttente) throw new ConflictException('Un échange attend déjà une réponse');
    const [echange] = await this.db
      .insert(echangesTour)
      .values({ likelembaId: id, demandeurId: moi.id, autreId: body.avecId, motif: body.motif || null })
      .returning();
    await this.prevenir(likelemba, [body.avecId], {
      titre: `${moi.nom} veut échanger son tour avec vous`,
      corps: `Likelemba « ${likelemba.nom} » : son tour ${mien.ordre}, votre tour ${autre.ordre}. Touchez pour répondre.`,
      cle: `echange-${echange.id}`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** L'autre membre accepte ou refuse l'échange ; accepté, les deux tours sont inversés. */
  @Post(':id/echanges/:eid/reponse')
  @HttpCode(200)
  async repondreEchange(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Param('eid', { schema: z.uuid() }) eid: string,
    @Body({ schema: reponseEchangeSchema }) body: z.infer<typeof reponseEchangeSchema>,
  ) {
    const likelemba = await this.likelembas.charger(id);
    await this.likelembas.membres(id, moi);
    const echange = await this.echangeEnAttente(id, eid);
    if (echange.autreId !== moi.id) throw new ForbiddenException('Seul le membre à qui on demande peut répondre');

    if (body.accepte) {
      await this.db.transaction(async (tx) => {
        const deux = await tx
          .select()
          .from(membresLikelemba)
          .where(
            and(
              eq(membresLikelemba.likelembaId, id),
              inArray(membresLikelemba.vendeurId, [echange.demandeurId, echange.autreId]),
            ),
          )
          .for('update');
        const tour = position(likelemba.debut, likelemba.frequence, await this.nombreMembres(id), jourLocal()).tour;
        if (deux.length !== 2 || deux.some((m) => m.ordre <= tour)) {
          throw new BadRequestException('Un de ces tours est déjà passé');
        }
        const [a, b] = deux;
        // Le tour est unique dans la likelemba : on passe par un tour provisoire (négatif).
        const ou = (vendeurId: string) =>
          and(eq(membresLikelemba.likelembaId, id), eq(membresLikelemba.vendeurId, vendeurId));
        await tx.update(membresLikelemba).set({ ordre: -a.ordre }).where(ou(a.vendeurId));
        await tx.update(membresLikelemba).set({ ordre: a.ordre }).where(ou(b.vendeurId));
        await tx.update(membresLikelemba).set({ ordre: b.ordre }).where(ou(a.vendeurId));
        await tx
          .update(echangesTour)
          .set({ statut: 'accepte', reponduLe: new Date() })
          .where(and(eq(echangesTour.id, eid), eq(echangesTour.statut, 'en_attente')));
      });
    } else {
      await this.db
        .update(echangesTour)
        .set({ statut: 'refuse', reponduLe: new Date() })
        .where(and(eq(echangesTour.id, eid), eq(echangesTour.statut, 'en_attente')));
    }
    await this.prevenir(likelemba, [echange.demandeurId], {
      titre: body.accepte
        ? `${moi.nom} a accepté d’échanger son tour avec vous`
        : `${moi.nom} n’a pas accepté l’échange de tour`,
      corps: `Likelemba « ${likelemba.nom} ». Touchez pour voir les tours.`,
      cle: `echange-${eid}-reponse`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** Celui qui a demandé l'échange le retire avant la réponse. */
  @Post(':id/echanges/:eid/annuler')
  @HttpCode(200)
  async annulerEchange(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Param('eid', { schema: z.uuid() }) eid: string,
  ) {
    await this.likelembas.membres(id, moi);
    const echange = await this.echangeEnAttente(id, eid);
    if (echange.demandeurId !== moi.id) throw new ForbiddenException('Seul celui qui a demandé peut annuler');
    await this.db
      .update(echangesTour)
      .set({ statut: 'annule', reponduLe: new Date() })
      .where(and(eq(echangesTour.id, eid), eq(echangesTour.statut, 'en_attente')));
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /**
   * L'organisatrice remplace un membre qui part (voyage, maladie) par une collègue du marché :
   * la nouvelle prend sa place, son tour et ce qu'il avait déjà cotisé. Seulement s'il n'a pas encore reçu.
   */
  @Post(':id/remplacer')
  @HttpCode(200)
  async remplacer(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: remplacerSchema }) body: z.infer<typeof remplacerSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    const membres = await this.likelembas.membres(id, moi);
    if (body.sortantId === moi.id) throw new BadRequestException('L’organisatrice ne peut pas se remplacer');
    const sortant = membres.find((m) => m.vendeurId === body.sortantId);
    if (!sortant) throw new NotFoundException('Ce vendeur n’est pas membre');
    if (membres.some((m) => m.vendeurId === body.remplacanteId)) throw new ConflictException('Elle est déjà membre');
    const tour = position(likelemba.debut, likelemba.frequence, membres.length, jourLocal()).tour;
    if (sortant.ordre <= tour) throw new BadRequestException('Ce membre a déjà reçu : on ne peut plus le remplacer');
    const [remplacante] = await this.db
      .select({ id: vendeurs.id })
      .from(vendeurs)
      .where(
        and(
          eq(vendeurs.id, body.remplacanteId),
          eq(vendeurs.marcheId, moi.marcheId ?? ''),
          eq(vendeurs.reseauActif, true),
          eq(vendeurs.suspendu, false),
        ),
      );
    if (!remplacante) throw new NotFoundException('Cette collègue est introuvable dans votre réseau');

    await this.db.transaction(async (tx) => {
      await tx
        .update(membresLikelemba)
        .set({
          vendeurId: body.remplacanteId,
          reglesAccepteesLe: null,
          operateur: null,
          numeroMobile: null,
          cleConfirmation: sql`replace(gen_random_uuid()::text, '-', '')`,
        })
        .where(and(eq(membresLikelemba.likelembaId, id), eq(membresLikelemba.vendeurId, body.sortantId)));
      await tx
        .update(cotisations)
        .set({ vendeurId: body.remplacanteId })
        .where(and(eq(cotisations.likelembaId, id), eq(cotisations.vendeurId, body.sortantId)));
      await tx
        .update(echangesTour)
        .set({ statut: 'annule', reponduLe: new Date() })
        .where(
          and(
            eq(echangesTour.likelembaId, id),
            eq(echangesTour.statut, 'en_attente'),
            or(eq(echangesTour.demandeurId, body.sortantId), eq(echangesTour.autreId, body.sortantId)),
          ),
        );
      await tx.insert(remplacementsLikelemba).values({
        likelembaId: id,
        sortantId: body.sortantId,
        remplacanteId: body.remplacanteId,
        ordre: sortant.ordre,
      });
    });
    await this.prevenir(likelemba, [body.remplacanteId], {
      titre: `${moi.nom} vous a mis dans la likelemba « ${likelemba.nom} »`,
      corps: `Vous prenez la place d’un membre : vous recevez au tour ${sortant.ordre}. Touchez pour lire les règles.`,
      cle: `remplacement-${id}-${body.remplacanteId}`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** L'organisatrice note une aide donnée avec la caisse sociale (deuil, maladie…). */
  @Post(':id/caisse-sociale/sorties')
  async sortieCaisse(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: sortieSchema }) body: z.infer<typeof sortieSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    if (likelemba.caisseSociale === null) throw new BadRequestException('Cette likelemba n’a pas de caisse sociale');
    const membres = await this.likelembas.membres(id, moi);
    if (!membres.some((m) => m.vendeurId === body.beneficiaireId)) throw new NotFoundException('Ce vendeur n’est pas membre');
    const [{ solde }] = await this.db
      .select({
        solde: sql<number>`(select count(*) from ${cotisations} where ${cotisations.likelembaId} = ${id})::int * ${likelemba.caisseSociale}
          - coalesce((select sum(${sortiesCaisseSociale.montant}) from ${sortiesCaisseSociale} where ${sortiesCaisseSociale.likelembaId} = ${id}), 0)::int`,
      })
      .from(likelembas)
      .where(eq(likelembas.id, id));
    if (body.montant > Number(solde)) {
      throw new BadRequestException(`Il reste seulement ${argent(Number(solde), likelemba.devise)} dans la caisse`);
    }
    await this.db.insert(sortiesCaisseSociale).values({ likelembaId: id, ...body });
    await this.prevenir(likelemba, membres.map((m) => m.vendeurId).filter((v) => v !== moi.id), {
      titre: `Caisse sociale : ${argent(body.montant, likelemba.devise)} donnés`,
      corps: `Likelemba « ${likelemba.nom} » : ${body.motif}.`,
      cle: `caisse-${id}-${Date.now()}`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  private async echangeEnAttente(likelembaId: string, eid: string) {
    const [echange] = await this.db
      .select()
      .from(echangesTour)
      .where(and(eq(echangesTour.id, eid), eq(echangesTour.likelembaId, likelembaId)));
    if (!echange) throw new NotFoundException('Échange introuvable');
    if (echange.statut !== 'en_attente') throw new ConflictException('Cet échange a déjà une réponse');
    return echange;
  }

  private async nombreMembres(likelembaId: string): Promise<number> {
    const [{ n }] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(membresLikelemba)
      .where(eq(membresLikelemba.likelembaId, likelembaId));
    return n;
  }

  private async prevenir(likelemba: Likelemba, vendeurIds: string[], message: { titre: string; corps: string; cle: string }) {
    const travail: TravailInfoLikelemba = {
      likelembaId: likelemba.id,
      vendeurIds,
      titre: message.titre,
      corps: message.corps,
    };
    await this.file.add(MESSAGE.infoLikelemba, travail, { ...OPTIONS_TRAVAIL, jobId: message.cle });
  }

  /** L'organisatrice arrête la likelemba (erreur, groupe dissous). */
  @Delete(':id')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.likelembas.organisee(id, moi);
    await this.db.delete(likelembas).where(and(eq(likelembas.id, id), eq(likelembas.createurId, moi.id)));
  }
}
