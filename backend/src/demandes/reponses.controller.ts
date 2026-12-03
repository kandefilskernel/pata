import { Body, Controller, Get, NotFoundException, Param, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { demandes, notifications, produits, reponses, vendeurs, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';

const auteurs = alias(vendeurs, 'auteurs');
const repondreSchema = z.object({ disponible: z.boolean() });

/** Écran « Demandes du réseau » (section 7) : demandes reçues, avec réponses Oui ou Non (section 5.2). */
@Controller('demandes')
export class ReponsesController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly reputation: ReputationService,
  ) {}

  @Get('recues')
  async recues(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
      .select({ demande: demandes, produit: produits, auteur: auteurs, maReponse: reponses.disponible })
      .from(notifications)
      .innerJoin(demandes, eq(demandes.id, notifications.demandeId))
      .innerJoin(produits, eq(produits.id, demandes.produitId))
      .innerJoin(auteurs, eq(auteurs.id, demandes.vendeurId))
      .leftJoin(reponses, and(eq(reponses.demandeId, demandes.id), eq(reponses.vendeurId, moi.id)))
      .where(and(eq(notifications.vendeurId, moi.id), eq(notifications.type, 'demande')))
      .orderBy(sql`${demandes.statut} <> 'ouverte'`, desc(demandes.creeLe))
      .limit(50);
    const notes = await this.reputation.de(lignes.map((l) => l.auteur.id));
    return lignes.map((l) => ({
      id: l.demande.id,
      statut: l.demande.statut,
      photoArticle: l.demande.photoArticle,
      creeLe: l.demande.creeLe,
      produit: l.produit,
      auteur: collegueDto(l.auteur, notes.get(l.auteur.id)),
      maReponse: l.maReponse, // null : pas encore répondu
    }));
  }

  /** Oui (« J'en ai ») ou Non. On peut changer d'avis : la dernière réponse compte. */
  @Put(':id/reponse')
  async repondre(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) demandeId: string,
    @Body({ schema: repondreSchema }) { disponible }: z.infer<typeof repondreSchema>,
  ) {
    // Seuls les vendeurs qui ont reçu la demande peuvent y répondre.
    const [recue] = await this.db
      .select({ statut: demandes.statut })
      .from(notifications)
      .innerJoin(demandes, eq(demandes.id, notifications.demandeId))
      .where(and(eq(notifications.vendeurId, moi.id), eq(notifications.demandeId, demandeId), eq(notifications.type, 'demande')));
    if (!recue) throw new NotFoundException('Demande introuvable');

    const [reponse] = await this.db
      .insert(reponses)
      .values({ demandeId, vendeurId: moi.id, disponible })
      .onConflictDoUpdate({
        target: [reponses.demandeId, reponses.vendeurId],
        set: { disponible, creeLe: sql`now()` },
      })
      .returning();
    if (disponible && recue.statut === 'ouverte') {
      await this.file.add(
        MESSAGE.reponse,
        { reponseId: reponse.id },
        { ...OPTIONS_TRAVAIL, jobId: `reponse-${reponse.id}` },
      );
    }
    return { demandeId, disponible: reponse.disponible };
  }
}
