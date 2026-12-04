import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { prets, vendeurs, type Pret, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { jourLocal } from './etat-credit.js';

const preteurs = alias(vendeurs, 'preteurs');
const emprunteurs = alias(vendeurs, 'emprunteurs');

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone (renvoi sans doublon)
  emprunteurId: z.uuid(),
  objet: z.string().trim().min(1).max(120), // « 2 sacs d'oignons »
  valeur: z.number().int().positive().max(100_000_000).nullable().optional(),
  echeance: z.iso.date().nullable().optional(),
});
const reponseSchema = z.object({ accepte: z.boolean() });

/**
 * Prêts de marchandise entre vendeurs (ajout du 4 décembre 2026).
 * Le prêteur note le prêt ; l'emprunteur confirme « Oui, j'ai reçu » (sinon le prêt ne compte pas) ;
 * seul le prêteur dit « Il m'a rendu ». Pata note, ne paie ni n'encaisse rien.
 */
@Controller('prets')
export class PretsController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly reputation: ReputationService,
  ) {}

  /** Ce que je dois et ce qu'on me doit : en cours d'abord, puis l'historique (100 derniers). */
  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
      .select({ pret: prets, preteur: preteurs, emprunteur: emprunteurs })
      .from(prets)
      .innerJoin(preteurs, eq(preteurs.id, prets.preteurId))
      .innerJoin(emprunteurs, eq(emprunteurs.id, prets.emprunteurId))
      .where(or(eq(prets.preteurId, moi.id), eq(prets.emprunteurId, moi.id)))
      .orderBy(sql`${prets.statut} not in ('en_attente', 'en_cours')`, desc(prets.creeLe))
      .limit(100);
    const reputations = await this.reputation.de(lignes.flatMap((l) => [l.preteur.id, l.emprunteur.id]));
    const aujourdhui = jourLocal();
    return lignes.map((l) => {
      const jePrete = l.preteur.id === moi.id;
      const collegue = jePrete ? l.emprunteur : l.preteur;
      return this.dto(l.pret, jePrete, collegueDto(collegue, reputations.get(collegue.id)), aujourdhui);
    });
  }

  /** « Je prête à un collègue » : il recevra un message pour confirmer. */
  @Post()
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (body.emprunteurId === moi.id) throw new BadRequestException('Choisissez un collègue');
    if (!moi.reseauActif || !moi.marcheId) throw new ForbiddenException('Activez le réseau pour prêter à un collègue');
    if (body.echeance && body.echeance < jourLocal()) throw new BadRequestException('La date de retour est passée');
    const [emprunteur] = await this.db
      .select()
      .from(vendeurs)
      .where(
        and(
          eq(vendeurs.id, body.emprunteurId),
          eq(vendeurs.marcheId, moi.marcheId),
          eq(vendeurs.reseauActif, true),
          eq(vendeurs.suspendu, false),
        ),
      );
    if (!emprunteur) throw new NotFoundException('Collègue introuvable dans votre réseau');

    await this.db
      .insert(prets)
      .values({
        id: body.id,
        preteurId: moi.id,
        emprunteurId: body.emprunteurId,
        objet: body.objet,
        valeur: body.valeur ?? null,
        echeance: body.echeance ?? null,
      })
      .onConflictDoNothing({ target: prets.id });
    const [pret] = await this.db.select().from(prets).where(eq(prets.id, body.id));
    if (pret.preteurId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');

    await this.file.add(MESSAGE.pret, { pretId: pret.id }, { ...OPTIONS_TRAVAIL, jobId: `pret-${pret.id}` });
    return this.dto(pret, true, collegueDto(emprunteur), jourLocal());
  }

  /** L'emprunteur : « Oui, j'ai reçu » ou « Non, je n'ai rien reçu ». */
  @Post(':id/reponse')
  @HttpCode(200)
  async repondre(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: reponseSchema }) body: z.infer<typeof reponseSchema>,
  ) {
    const [pret] = await this.db
      .update(prets)
      .set({ statut: body.accepte ? 'en_cours' : 'refuse' })
      .where(and(eq(prets.id, id), eq(prets.emprunteurId, moi.id), eq(prets.statut, 'en_attente')))
      .returning();
    if (!pret) throw await this.introuvableOuDejaFait(id, moi, 'emprunteur');
    await this.file.add(MESSAGE.pretReponse, { pretId: id }, { ...OPTIONS_TRAVAIL, jobId: `pret-reponse-${id}` });
    return { id, statut: pret.statut };
  }

  /** Le prêteur : « Il m'a rendu ». */
  @Post(':id/rendu')
  @HttpCode(200)
  async rendu(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const [pret] = await this.db
      .update(prets)
      .set({ statut: 'rendu', renduLe: new Date() })
      .where(and(eq(prets.id, id), eq(prets.preteurId, moi.id), eq(prets.statut, 'en_cours')))
      .returning();
    if (!pret) throw await this.introuvableOuDejaFait(id, moi, 'preteur');
    await this.file.add(MESSAGE.pretRendu, { pretId: id }, { ...OPTIONS_TRAVAIL, jobId: `pret-rendu-${id}` });
    return { id, statut: pret.statut };
  }

  private async introuvableOuDejaFait(id: string, moi: Vendeur, role: 'preteur' | 'emprunteur') {
    const [pret] = await this.db
      .select({ statut: prets.statut })
      .from(prets)
      .where(and(eq(prets.id, id), eq(role === 'preteur' ? prets.preteurId : prets.emprunteurId, moi.id)));
    if (!pret) return new NotFoundException('Prêt introuvable');
    return new ConflictException(
      pret.statut === 'en_attente' ? 'Le collègue n’a pas encore confirmé ce prêt' : 'Ce prêt est déjà réglé',
    );
  }

  private dto(p: Pret, jePrete: boolean, collegue: ReturnType<typeof collegueDto>, aujourdhui: string) {
    return {
      id: p.id,
      role: jePrete ? 'prete' : 'emprunte', // prêté : on me doit ; emprunté : je dois
      collegue,
      objet: p.objet,
      valeur: p.valeur,
      echeance: p.echeance,
      enRetard: p.statut === 'en_cours' && p.echeance !== null && p.echeance < aujourdhui,
      statut: p.statut,
      renduLe: p.renduLe,
      creeLe: p.creeLe,
    };
  }
}
