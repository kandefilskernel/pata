import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, ilike, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { produits } from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';

const listerSchema = z.object({
  q: z.string().trim().max(60).optional(),
  categorie: z.string().trim().max(60).optional(),
});
const creerSchema = z.object({
  nom: z.string().trim().min(1).max(80),
  categorie: z.string().trim().min(1).max(60).nullable().optional(),
  unite: z.string().trim().min(1).max(20).nullable().optional(),
});

/** Catalogue commun des produits (section 9.3). */
@Controller('produits')
export class ProduitsController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  @Get()
  lister(@Query({ schema: listerSchema }) query: z.infer<typeof listerSchema>) {
    return this.db
      .select()
      .from(produits)
      .where(
        and(
          query.q ? ilike(produits.nom, motifRecherche(query.q)) : undefined,
          query.categorie ? sql`lower(${produits.categorie}) = lower(${query.categorie})` : undefined,
        ),
      )
      .orderBy(asc(produits.nom))
      .limit(50);
  }

  /** « + Ajouter un produit » : réutilise le produit s'il existe déjà sous ce nom. */
  @Post()
  async creer(@Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    await this.db
      .insert(produits)
      .values({ nom: body.nom, categorie: body.categorie ?? null, unite: body.unite ?? null })
      .onConflictDoNothing();
    const [produit] = await this.db
      .select()
      .from(produits)
      .where(eq(sql`lower(${produits.nom})`, body.nom.toLowerCase()));
    return produit;
  }
}
