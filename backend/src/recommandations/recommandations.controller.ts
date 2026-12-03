import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { demandes, notes, produits, recommandations, vendeurs, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';

const sources = alias(vendeurs, 'sources');
const destinations = alias(vendeurs, 'destinations');
const mesNotes = alias(notes, 'mes_notes');

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone (renvoi sans doublon)
  destinationId: z.uuid(),
  demandeId: z.uuid().nullable().optional(),
});
const confirmerSchema = z.object({
  confirmee: z.boolean(),
  // Montant convenu entre les deux vendeurs, payé hors de Pata par mobile money [TAUX À DÉFINIR].
  prime: z.number().int().positive().max(10_000_000).nullable().optional(),
});
const noterSchema = z.object({
  valeur: z.number().int().min(1).max(5),
  commentaire: z.string().trim().max(300).nullable().optional(),
});

/** Seuil d'alerte pour l'équipe (section 9.4) : nombre de notes de 1 ou 2. */
const SEUIL_MAUVAISES_NOTES = 3;

/** Dépannages (section 5.2) : client envoyé chez un collègue, confirmation, notes, primes. */
@Controller()
export class RecommandationsController {
  private readonly logger = new Logger(RecommandationsController.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly reputation: ReputationService,
  ) {}

  /** Écran « Mon réseau » : badge, dépannages donnés et reçus, primes à recevoir. */
  @Get('moi/reseau')
  monReseau(@CurrentUser() moi: Vendeur) {
    return this.reputation.statistiques(moi.id);
  }

  /** « J'envoie le client » : après avoir appelé un collègue qui a le produit. */
  @Post('recommandations')
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (body.destinationId === moi.id) throw new BadRequestException('Choisissez un collègue');
    if (!moi.reseauActif || !moi.marcheId) throw new ForbiddenException('Activez le réseau pour envoyer un client');
    const [destination] = await this.db
      .select({ id: vendeurs.id })
      .from(vendeurs)
      .where(and(eq(vendeurs.id, body.destinationId), eq(vendeurs.marcheId, moi.marcheId), eq(vendeurs.reseauActif, true), eq(vendeurs.suspendu, false)));
    if (!destination) throw new NotFoundException('Collègue introuvable dans votre réseau');
    if (body.demandeId) {
      const [demande] = await this.db
        .select({ id: demandes.id })
        .from(demandes)
        .where(and(eq(demandes.id, body.demandeId), eq(demandes.vendeurId, moi.id)));
      if (!demande) throw new NotFoundException('Demande introuvable');
    }

    await this.db
      .insert(recommandations)
      .values({ id: body.id, vendeurSourceId: moi.id, vendeurDestinationId: body.destinationId, demandeId: body.demandeId ?? null })
      .onConflictDoNothing({ target: recommandations.id });
    const [recommandation] = await this.db.select().from(recommandations).where(eq(recommandations.id, body.id));
    if (recommandation.vendeurSourceId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');

    // La demande a trouvé preneur : on ne dérange plus les autres collègues.
    if (recommandation.demandeId) {
      await this.db
        .update(demandes)
        .set({ statut: 'satisfaite' })
        .where(and(eq(demandes.id, recommandation.demandeId), eq(demandes.statut, 'ouverte')));
    }
    await this.file.add(
      MESSAGE.recommandation,
      { recommandationId: recommandation.id },
      { ...OPTIONS_TRAVAIL, jobId: `recommandation-${recommandation.id}` },
    );
    return recommandation;
  }

  /** Historique des dépannages donnés et reçus (section 5.2). */
  @Get('recommandations')
  async historique(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
      .select({
        recommandation: recommandations,
        source: sources,
        destination: destinations,
        produit: produits,
        maNote: mesNotes.valeur,
      })
      .from(recommandations)
      .innerJoin(sources, eq(sources.id, recommandations.vendeurSourceId))
      .innerJoin(destinations, eq(destinations.id, recommandations.vendeurDestinationId))
      .leftJoin(demandes, eq(demandes.id, recommandations.demandeId))
      .leftJoin(produits, eq(produits.id, demandes.produitId))
      .leftJoin(mesNotes, and(eq(mesNotes.recommandationId, recommandations.id), eq(mesNotes.auteurId, moi.id)))
      .where(or(eq(recommandations.vendeurSourceId, moi.id), eq(recommandations.vendeurDestinationId, moi.id)))
      .orderBy(desc(recommandations.creeLe))
      .limit(100);

    const reputations = await this.reputation.de(lignes.flatMap((l) => [l.source.id, l.destination.id]));
    return lignes.map((l) => {
      const donne = l.source.id === moi.id;
      const collegue = donne ? l.destination : l.source;
      return {
        id: l.recommandation.id,
        role: donne ? 'donne' : 'recu', // donné : j'ai envoyé mon client ; reçu : on m'a envoyé un client
        collegue: collegueDto(collegue, reputations.get(collegue.id)),
        produit: l.produit,
        confirmee: l.recommandation.confirmee,
        prime: l.recommandation.prime,
        primeRecue: l.recommandation.primeRecue,
        maNote: l.maNote,
        creeLe: l.recommandation.creeLe,
      };
    });
  }

  /** Le vendeur qui a reçu le client confirme la vente : seule cette confirmation compte (section 9.4). */
  @Post('recommandations/:id/confirmation')
  @HttpCode(200)
  async confirmer(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: confirmerSchema }) body: z.infer<typeof confirmerSchema>,
  ) {
    const [recommandation] = await this.db
      .update(recommandations)
      .set({ confirmee: body.confirmee, prime: body.confirmee ? (body.prime ?? null) : null })
      .where(and(eq(recommandations.id, id), eq(recommandations.vendeurDestinationId, moi.id), isNull(recommandations.confirmee)))
      .returning();
    if (!recommandation) {
      await this.verifierExiste(id, moi, 'destination');
      throw new ConflictException('Vous avez déjà répondu');
    }
    await this.file.add(MESSAGE.confirmation, { recommandationId: id }, { ...OPTIONS_TRAVAIL, jobId: `confirmation-${id}` });
    return recommandation;
  }

  /** Le vendeur qui a recommandé a reçu sa prime (payée hors de Pata). */
  @Post('recommandations/:id/prime-recue')
  @HttpCode(204)
  async primeRecue(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const [ligne] = await this.db
      .update(recommandations)
      .set({ primeRecue: true })
      .where(
        and(
          eq(recommandations.id, id),
          eq(recommandations.vendeurSourceId, moi.id),
          eq(recommandations.confirmee, true),
          isNotNull(recommandations.prime),
        ),
      )
      .returning({ id: recommandations.id });
    if (!ligne) throw new NotFoundException('Prime introuvable');
  }

  /** Note de 1 à 5, après un dépannage confirmé ; chacun note l'autre. */
  @Post('recommandations/:id/note')
  @HttpCode(200)
  async noter(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: noterSchema }) body: z.infer<typeof noterSchema>,
  ) {
    const [recommandation] = await this.db
      .select()
      .from(recommandations)
      .where(
        and(
          eq(recommandations.id, id),
          or(eq(recommandations.vendeurSourceId, moi.id), eq(recommandations.vendeurDestinationId, moi.id)),
        ),
      );
    if (!recommandation) throw new NotFoundException('Dépannage introuvable');
    if (recommandation.confirmee !== true) throw new ConflictException('On note seulement un dépannage confirmé');
    const cibleId =
      recommandation.vendeurSourceId === moi.id ? recommandation.vendeurDestinationId : recommandation.vendeurSourceId;

    await this.db
      .insert(notes)
      .values({ recommandationId: id, auteurId: moi.id, cibleId, valeur: body.valeur, commentaire: body.commentaire ?? null })
      .onConflictDoUpdate({
        target: [notes.recommandationId, notes.auteurId],
        set: { valeur: body.valeur, commentaire: body.commentaire ?? null, creeLe: sql`now()` },
      });

    if (body.valeur <= 2 && (await this.reputation.mauvaisesNotes(cibleId)) >= SEUIL_MAUVAISES_NOTES) {
      this.logger.warn(`Vendeur ${cibleId} : mauvaises notes répétées, à examiner par l'équipe`);
    }
    return { recommandationId: id, valeur: body.valeur };
  }

  private async verifierExiste(id: string, moi: Vendeur, role: 'destination'): Promise<void> {
    const [ligne] = await this.db
      .select({ id: recommandations.id })
      .from(recommandations)
      .where(and(eq(recommandations.id, id), eq(recommandations.vendeurDestinationId, moi.id)));
    if (!ligne) throw new NotFoundException(`Dépannage introuvable (${role})`);
  }
}
