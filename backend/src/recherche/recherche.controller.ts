import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, ilike, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { produits, stocks, vendeurs, type Vendeur } from '../db/schema.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { estPeuFiable, motifRecherche } from './motif.js';

const rechercheSchema = z.object({ q: z.string().trim().min(2).max(60) });

/** « Un client cherche… » (section 5.1) : qui, dans mon marché, a ce produit ? */
@Controller('recherche')
export class RechercheController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reputation: ReputationService,
  ) {}

  @Get()
  async chercher(@CurrentUser() moi: Vendeur, @Query({ schema: rechercheSchema }) { q }: z.infer<typeof rechercheSchema>) {
    // Section 9.4 : seuls les vendeurs avec le réseau activé voient les stocks.
    if (!moi.reseauActif) throw new ForbiddenException('Activez le réseau pour voir les stocks de vos collègues');
    if (!moi.marcheId) throw new ForbiddenException('Choisissez votre marché dans votre profil');

    const lignes = await this.db
      .select({ vendeur: vendeurs, produit: produits, etat: stocks.etat, photo: stocks.photo, misAJourLe: stocks.misAJourLe })
      .from(stocks)
      .innerJoin(vendeurs, eq(vendeurs.id, stocks.vendeurId))
      .innerJoin(produits, eq(produits.id, stocks.produitId))
      .where(
        and(
          eq(vendeurs.marcheId, moi.marcheId),
          eq(vendeurs.reseauActif, true), eq(vendeurs.suspendu, false),
          ne(vendeurs.id, moi.id),
          inArray(stocks.etat, ['j_en_ai', 'peu']),
          ilike(produits.nom, motifRecherche(q)),
        ),
      )
      // « J'en ai » avant « Peu », puis les stocks les plus frais.
      .orderBy(sql`${stocks.etat} = 'peu'`, desc(stocks.misAJourLe), asc(vendeurs.nom))
      .limit(30);

    const reputations = await this.reputation.de(lignes.map((l) => l.vendeur.id));
    return lignes.map((l) => ({
      vendeur: collegueDto(l.vendeur, reputations.get(l.vendeur.id)),
      produit: l.produit,
      etat: l.etat,
      photo: l.photo, // photo de l'article chez ce collègue
      misAJourLe: l.misAJourLe,
      peuFiable: estPeuFiable(l.misAJourLe),
    }));
  }
}
