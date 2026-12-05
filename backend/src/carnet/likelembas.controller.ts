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
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { cotisations, likelembas, membresLikelemba, vendeurs, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { jourLocal } from './etat-credit.js';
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
        })
        .onConflictDoNothing({ target: likelembas.id })
        .returning({ id: likelembas.id });
      if (!ligne) return false; // renvoi : déjà créée
      await tx
        .insert(membresLikelemba)
        .values(
          body.membres.map((vendeurId, i) => ({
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

  /** L'organisatrice arrête la likelemba (erreur, groupe dissous). */
  @Delete(':id')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.likelembas.organisee(id, moi);
    await this.db.delete(likelembas).where(and(eq(likelembas.id, id), eq(likelembas.createurId, moi.id)));
  }
}
