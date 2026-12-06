import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, eq, ilike, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isUniqueViolation, type Database } from '../db/database.js';
import { commandesGroupees, demandes, notifications, produits, stocks, type Vendeur } from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard } from './permissions.js';

const listerSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  categorie: z.string().trim().max(60).optional(),
  sansCategorie: z.stringbool().optional(),
});
const modifierSchema = z
  .object({
    nom: z.string().trim().min(1).max(80),
    categorie: z.string().trim().min(1).max(60).nullable(),
    unite: z.string().trim().min(1).max(20).nullable(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Rien à modifier');
const fusionnerSchema = z.object({ versId: z.uuid() });

/** Nombre d'utilisations d'un produit, calculé par des sous-requêtes sur des colonnes indexées. */
const utilisations = {
  stocks: sql<number>`(select count(*) from stocks s where s.produit_id = "produits"."id")`.mapWith(Number),
  demandes: sql<number>`(select count(*) from demandes d where d.produit_id = "produits"."id")`.mapWith(Number),
};

/**
 * Catalogue commun des produits (section 9.3). Les vendeuses ajoutent des produits elles-mêmes :
 * l'équipe corrige les noms, range dans les catégories et fusionne les doublons (« Tomate » et « Tomates »).
 */
@Controller('admin/produits')
@UseGuards(PermissionGuard)
export class AdminCatalogueController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly journal: JournalService,
  ) {}

  @Get()
  @Exige('voir')
  async lister(@Query({ schema: listerSchema }) query: z.infer<typeof listerSchema>) {
    const filtre = and(
      query.q ? ilike(produits.nom, motifRecherche(query.q)) : undefined,
      query.categorie ? sql`lower(${produits.categorie}) = lower(${query.categorie})` : undefined,
      query.sansCategorie ? sql`${produits.categorie} is null` : undefined,
    );
    const [elements, [{ total }]] = await Promise.all([
      this.db
        .select({ id: produits.id, nom: produits.nom, categorie: produits.categorie, unite: produits.unite, ...utilisations })
        .from(produits)
        .where(filtre)
        .orderBy(asc(produits.nom), asc(produits.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db.select({ total: count() }).from(produits).where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  @Patch(':id')
  @Exige('gerer')
  async modifier(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: modifierSchema }) body: z.infer<typeof modifierSchema>,
  ) {
    try {
      return await this.db.transaction(async (tx) => {
        const [avant] = await tx.select().from(produits).where(eq(produits.id, id)).for('update');
        if (!avant) throw new NotFoundException('Produit introuvable');
        const [produit] = await tx.update(produits).set(body).where(eq(produits.id, id)).returning();
        await this.journal.noter(moi.id, { action: 'produit.modifier', cibleType: 'produit', cibleId: id, details: { avant, apres: body } }, tx);
        return produit;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Un produit porte déjà ce nom : fusionnez-les plutôt');
      throw error;
    }
  }

  /**
   * Fusionne un doublon dans un autre produit : stocks, demandes, alertes et commandes passent sur
   * le produit gardé, puis le doublon disparaît. Un vendeur qui avait les deux garde son stock du produit gardé.
   */
  @Post(':id/fusionner')
  @Exige('gerer')
  @HttpCode(200)
  async fusionner(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: fusionnerSchema }) body: z.infer<typeof fusionnerSchema>,
  ) {
    if (id === body.versId) throw new BadRequestException('Choisissez un autre produit');
    return this.db.transaction(async (tx) => {
      // Verrouillés dans un ordre fixe : deux fusions croisées ne s'attendent pas l'une l'autre.
      const lus = await tx
        .select()
        .from(produits)
        .where(inArray(produits.id, [id, body.versId]))
        .orderBy(asc(produits.id))
        .for('update');
      const source = lus.find((p) => p.id === id);
      const cible = lus.find((p) => p.id === body.versId);
      if (!source || !cible) throw new NotFoundException('Produit introuvable');

      const doublons = await tx
        .delete(stocks)
        .where(
          and(
            eq(stocks.produitId, id),
            sql`exists (select 1 from stocks s2 where s2.vendeur_id = ${stocks.vendeurId} and s2.produit_id = ${body.versId})`,
          ),
        )
        .returning({ id: stocks.id });
      const deplaces = await tx.update(stocks).set({ produitId: body.versId }).where(eq(stocks.produitId, id)).returning({ id: stocks.id });
      const demandesDeplacees = await tx
        .update(demandes)
        .set({ produitId: body.versId })
        .where(eq(demandes.produitId, id))
        .returning({ id: demandes.id });
      await tx.update(notifications).set({ produitId: body.versId }).where(eq(notifications.produitId, id));
      await tx.update(commandesGroupees).set({ produitId: body.versId }).where(eq(commandesGroupees.produitId, id));
      await tx.delete(produits).where(eq(produits.id, id));

      const compteurs = {
        stocksDeplaces: deplaces.length,
        stocksEnDouble: doublons.length,
        demandesDeplacees: demandesDeplacees.length,
      };
      await this.journal.noter(
        moi.id,
        {
          action: 'produit.fusionner',
          cibleType: 'produit',
          cibleId: body.versId,
          details: { source: source.nom, sourceId: id, cible: cible.nom, ...compteurs },
        },
        tx,
      );
      return { garde: cible, ...compteurs };
    });
  }

  /** Seulement un produit que personne n'utilise ; sinon, il faut le fusionner dans un autre. */
  @Delete(':id')
  @Exige('gerer')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.db.transaction(async (tx) => {
      const [produit] = await tx
        .select({ id: produits.id, nom: produits.nom, ...utilisations })
        .from(produits)
        .where(eq(produits.id, id))
        .for('update');
      if (!produit) throw new NotFoundException('Produit introuvable');
      const [{ commandes }] = await tx.select({ commandes: count() }).from(commandesGroupees).where(eq(commandesGroupees.produitId, id));
      if (produit.stocks > 0 || produit.demandes > 0 || commandes > 0) {
        throw new ConflictException('Ce produit est utilisé : fusionnez-le dans un autre plutôt');
      }
      await tx.delete(notifications).where(eq(notifications.produitId, id));
      await tx.delete(produits).where(eq(produits.id, id));
      await this.journal.noter(moi.id, { action: 'produit.supprimer', cibleType: 'produit', cibleId: id, details: { nom: produit.nom } }, tx);
    });
  }
}
