import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  biens,
  demandesLogement,
  devise,
  reponsesLogement,
  statutDemandeLogement,
  vendeurs,
  type DemandeLogement,
  type Vendeur,
} from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL, type TravailLogement, type TravailReponseLogement } from '../notifications/files.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { VendeursRepository } from '../vendeurs/vendeurs.repository.js';
import { couvreQuartier } from './quartiers.js';

const facultatif = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((t) => t || null)
    .nullable();

const demanderSchema = z.object({
  quartier: z.string().trim().min(1).max(80),
  budgetMax: z.number().int().positive().max(1_000_000_000),
  devise: z.enum(devise.enumValues).default('USD'),
  chambres: z.number().int().min(1).max(20).nullable().optional(),
  note: facultatif(300).optional(),
});
const modifierSchema = z.object({ statut: z.enum(statutDemandeLogement.enumValues) });
const repondreSchema = z.object({ bienId: z.uuid().optional() });

/**
 * Demandes de logement (étape 3 des métiers) : « je cherche 2 chambres à Matete, 100 $ max ».
 * Les commissionnaires qui couvrent ce quartier sont prévenus ; ils répondent en montrant une de leurs
 * maisons, ou en disant seulement qu'ils peuvent aider, et la personne les appelle.
 */
@Controller('logement')
export class LogementController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly diffusion: Queue<TravailLogement | TravailReponseLogement>,
    private readonly vendeurs: VendeursRepository,
    private readonly reputation: ReputationService,
  ) {}

  /** Je cherche une maison : enregistre la demande et prévient les commissionnaires en arrière-plan. */
  @Post()
  async demander(@CurrentUser() moi: Vendeur, @Body({ schema: demanderSchema }) body: z.infer<typeof demanderSchema>) {
    const ville = await this.vendeurs.villeDe(moi);
    if (!ville) throw new BadRequestException('Choisissez d’abord votre ville dans votre profil');
    const [demande] = await this.db
      .insert(demandesLogement)
      .values({ ...body, auteurId: moi.id, ville })
      .returning();
    await this.diffusion.add(MESSAGE.logement, { demandeLogementId: demande.id }, { ...OPTIONS_TRAVAIL, jobId: `logement-${demande.id}` });
    return demandeDto(demande);
  }

  /** Mes demandes, avec les commissionnaires qui ont répondu (et la maison qu'ils proposent). */
  @Get('miennes')
  async miennes(@CurrentUser() moi: Vendeur) {
    const demandes = await this.db
      .select()
      .from(demandesLogement)
      .where(eq(demandesLogement.auteurId, moi.id))
      .orderBy(desc(demandesLogement.creeLe))
      .limit(30);
    if (demandes.length === 0) return [];
    const lignes = await this.db
      .select({ reponse: reponsesLogement, commissionnaire: vendeurs, bien: biens })
      .from(reponsesLogement)
      .innerJoin(vendeurs, eq(vendeurs.id, reponsesLogement.commissionnaireId))
      .leftJoin(biens, eq(biens.id, reponsesLogement.bienId))
      .where(inArray(reponsesLogement.demandeId, demandes.map((d) => d.id)))
      .orderBy(desc(reponsesLogement.creeLe));
    const reputations = await this.reputation.de([...new Set(lignes.map((l) => l.commissionnaire.id))]);
    return demandes.map((d) => ({
      ...demandeDto(d),
      reponses: lignes
        .filter((l) => l.reponse.demandeId === d.id && !l.commissionnaire.suspendu)
        .map((l) => ({
          id: l.reponse.id,
          commissionnaire: collegueDto(l.commissionnaire, reputations.get(l.commissionnaire.id)),
          // Une maison déjà louée n'est plus proposée.
          bien: l.bien && l.bien.statut === 'disponible' ? bienResume(l.bien) : null,
        })),
    }));
  }

  /** Demandes ouvertes de ma ville, celles de mes quartiers d'abord : « Demandes de logement » du commissionnaire. */
  @Get('recues')
  async recues(@CurrentUser() moi: Vendeur) {
    if (moi.metier !== 'commissionnaire') throw new ForbiddenException('Réservé aux commissionnaires');
    const ville = await this.vendeurs.villeDe(moi);
    if (!ville) return [];
    const lignes = await this.db
      .select({ demande: demandesLogement, auteur: vendeurs, maReponse: reponsesLogement.id })
      .from(demandesLogement)
      .innerJoin(vendeurs, eq(vendeurs.id, demandesLogement.auteurId))
      .leftJoin(
        reponsesLogement,
        and(eq(reponsesLogement.demandeId, demandesLogement.id), eq(reponsesLogement.commissionnaireId, moi.id)),
      )
      .where(
        and(
          sql`lower(${demandesLogement.ville}) = lower(${ville})`,
          eq(demandesLogement.statut, 'ouverte'),
          eq(vendeurs.suspendu, false),
        ),
      )
      .orderBy(desc(demandesLogement.creeLe))
      .limit(100);
    const reputations = await this.reputation.de([...new Set(lignes.map((l) => l.auteur.id))]);
    return lignes
      .map(({ demande, auteur, maReponse }) => ({
        ...demandeDto(demande),
        dansMesQuartiers: couvreQuartier(moi.emplacement, demande.quartier),
        dejaRepondu: maReponse !== null,
        auteur: collegueDto(auteur, reputations.get(auteur.id)),
      }))
      .filter((d) => d.auteur.id !== moi.id)
      .sort((a, b) => Number(b.dansMesQuartiers) - Number(a.dansMesQuartiers)); // à égalité, les plus récentes d'abord
  }

  /** Je réponds : avec une de mes maisons disponibles, ou sans (« je peux vous aider »). */
  @Post(':id/reponses')
  @HttpCode(200)
  async repondre(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: repondreSchema }) body: z.infer<typeof repondreSchema>,
  ) {
    if (moi.metier !== 'commissionnaire') throw new ForbiddenException('Réservé aux commissionnaires');
    const [demande] = await this.db.select().from(demandesLogement).where(eq(demandesLogement.id, id));
    if (!demande || demande.statut !== 'ouverte') throw new NotFoundException('Demande introuvable ou déjà close');
    if (demande.auteurId === moi.id) throw new BadRequestException('C’est votre propre demande');
    if (body.bienId) {
      const [bien] = await this.db.select().from(biens).where(eq(biens.id, body.bienId));
      if (!bien || bien.auteurId !== moi.id) throw new NotFoundException('Annonce introuvable');
      if (bien.statut !== 'disponible' || bien.type !== 'location') {
        throw new BadRequestException('Proposez une maison à louer encore disponible');
      }
    }
    const deja = await this.db
      .select({ id: reponsesLogement.id })
      .from(reponsesLogement)
      .where(and(eq(reponsesLogement.demandeId, id), eq(reponsesLogement.commissionnaireId, moi.id)));
    const [reponse] = await this.db
      .insert(reponsesLogement)
      .values({ demandeId: id, commissionnaireId: moi.id, bienId: body.bienId ?? null })
      .onConflictDoUpdate({
        target: [reponsesLogement.demandeId, reponsesLogement.commissionnaireId],
        set: { bienId: body.bienId ?? null },
      })
      .returning();
    // Une seule alerte par commissionnaire et par demande : répondre de nouveau change la maison, sans re-prévenir.
    if (deja.length === 0) {
      await this.diffusion.add(MESSAGE.reponseLogement, { reponseLogementId: reponse.id }, { ...OPTIONS_TRAVAIL, jobId: `reponse-logement-${reponse.id}` });
    }
    return { id: reponse.id, demandeId: id, bienId: reponse.bienId };
  }

  /** « J'ai trouvé » : la demande ne sort plus. */
  @Patch(':id')
  async modifier(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: modifierSchema }) body: z.infer<typeof modifierSchema>,
  ) {
    const demande = await this.laMienne(moi, id);
    const [modifiee] = await this.db
      .update(demandesLogement)
      .set({ statut: body.statut })
      .where(eq(demandesLogement.id, demande.id))
      .returning();
    return demandeDto(modifiee);
  }

  @Delete(':id')
  @HttpCode(204)
  async retirer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const demande = await this.laMienne(moi, id);
    await this.db.delete(demandesLogement).where(eq(demandesLogement.id, demande.id));
  }

  private async laMienne(moi: Vendeur, id: string): Promise<DemandeLogement> {
    const [demande] = await this.db.select().from(demandesLogement).where(eq(demandesLogement.id, id));
    if (!demande) throw new NotFoundException('Demande introuvable');
    if (demande.auteurId !== moi.id) throw new ForbiddenException('Ce n’est pas votre demande');
    return demande;
  }
}

function demandeDto(d: DemandeLogement) {
  return {
    id: d.id,
    ville: d.ville,
    quartier: d.quartier,
    budgetMax: d.budgetMax,
    devise: d.devise,
    chambres: d.chambres,
    note: d.note,
    statut: d.statut,
    creeLe: d.creeLe,
  };
}

function bienResume(b: typeof biens.$inferSelect) {
  return {
    id: b.id,
    quartier: b.quartier,
    prix: b.prix,
    devise: b.devise,
    chambres: b.chambres,
    garantieMois: b.garantieMois,
    commission: b.commission,
    photo: b.photo,
  };
}
