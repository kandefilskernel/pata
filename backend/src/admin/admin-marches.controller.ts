import {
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
import { and, asc, count, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isUniqueViolation, type Database } from '../db/database.js';
import { categories, commandesGroupees, marches, vendeurs, type Vendeur } from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard } from './permissions.js';

const texte = (max: number) => z.string().trim().min(1).max(max);
const marcheSchema = z.object({ nom: texte(80), ville: texte(60), zone: texte(60).nullable().optional() });
const modifierMarcheSchema = marcheSchema.partial();
const listerMarchesSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  ville: z.string().trim().max(60).optional(),
});
const categorieSchema = z.object({ nom: texte(60) });

/** Pour les marchés vides : le comité d'un marché sans identifiant ne doit rien voir. */
const AUCUN = '00000000-0000-0000-0000-000000000000';

/** Marchés et villes (sections 5.3 et 12, phase 3), catégories proposées à l'inscription. */
@Controller('admin')
@UseGuards(PermissionGuard)
export class AdminMarchesController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly journal: JournalService,
  ) {}

  /** Le comité ne voit que son marché ; l'équipe cherche parmi tous, page par page. */
  @Get('marches')
  @Exige('tableau')
  async marches(@CurrentUser() moi: Vendeur, @Query({ schema: listerMarchesSchema }) query: z.infer<typeof listerMarchesSchema>) {
    const filtre = and(
      moi.role === 'comite' ? eq(marches.id, moi.marcheId ?? AUCUN) : undefined,
      query.q
        ? or(ilike(marches.nom, motifRecherche(query.q)), ilike(marches.ville, motifRecherche(query.q)), ilike(marches.zone, motifRecherche(query.q)))
        : undefined,
      query.ville ? sql`lower(${marches.ville}) = lower(${query.ville})` : undefined,
    );
    const [lignes, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: marches.id,
          nom: marches.nom,
          ville: marches.ville,
          zone: marches.zone,
          // « marches.id » écrit en toutes lettres : dans une requête sur une seule table, Drizzle
          // n'ajoute pas le nom de la table, et « id » désignerait alors le vendeur de la sous-requête.
          vendeurs: sql<number>`(select count(*) from vendeurs v where v.marche_id = "marches"."id" and v.nom is not null)`.mapWith(Number),
        })
        .from(marches)
        .where(filtre)
        .orderBy(asc(marches.ville), asc(marches.nom), asc(marches.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db.select({ total: count() }).from(marches).where(filtre),
    ]);
    return enPage(lignes, total, query);
  }

  /** Extension à d'autres marchés et villes (sections 5.3 et 12, phase 3). */
  @Post('marches')
  @Exige('gerer')
  async creerMarche(@CurrentUser() moi: Vendeur, @Body({ schema: marcheSchema }) body: z.infer<typeof marcheSchema>) {
    return this.db.transaction(async (tx) => {
      const [marche] = await tx
        .insert(marches)
        .values({ nom: body.nom, ville: body.ville, zone: body.zone ?? null })
        .returning();
      await this.journal.noter(moi.id, { action: 'marche.creer', cibleType: 'marche', cibleId: marche.id, details: { ...body } }, tx);
      return marche;
    });
  }

  @Patch('marches/:id')
  @Exige('gerer')
  async modifierMarche(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: modifierMarcheSchema }) body: z.infer<typeof modifierMarcheSchema>,
  ) {
    return this.db.transaction(async (tx) => {
      const [avant] = await tx.select().from(marches).where(eq(marches.id, id)).for('update');
      if (!avant) throw new NotFoundException('Marché introuvable');
      const [marche] = await tx.update(marches).set(body).where(eq(marches.id, id)).returning();
      await this.journal.noter(moi.id, { action: 'marche.modifier', cibleType: 'marche', cibleId: id, details: { avant, apres: body } }, tx);
      return marche;
    });
  }

  /** Seulement un marché vide : on ne retire pas le marché de vendeurs inscrits ni ses commandes. */
  @Delete('marches/:id')
  @Exige('gerer')
  @HttpCode(204)
  async supprimerMarche(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.db.transaction(async (tx) => {
      const [marche] = await tx.select().from(marches).where(eq(marches.id, id)).for('update');
      if (!marche) throw new NotFoundException('Marché introuvable');
      const [[{ inscrits }], [{ commandes }]] = await Promise.all([
        tx.select({ inscrits: count() }).from(vendeurs).where(eq(vendeurs.marcheId, id)),
        tx.select({ commandes: count() }).from(commandesGroupees).where(eq(commandesGroupees.marcheId, id)),
      ]);
      if (inscrits > 0 || commandes > 0) {
        throw new ConflictException('Ce marché a des vendeurs ou des commandes : il ne peut pas être retiré');
      }
      await tx.delete(marches).where(eq(marches.id, id));
      await this.journal.noter(moi.id, { action: 'marche.supprimer', cibleType: 'marche', cibleId: id, details: { ...marche } }, tx);
    });
  }

  @Post('categories')
  @Exige('gerer')
  async creerCategorie(@CurrentUser() moi: Vendeur, @Body({ schema: categorieSchema }) body: z.infer<typeof categorieSchema>) {
    try {
      return await this.db.transaction(async (tx) => {
        const [categorie] = await tx.insert(categories).values({ nom: body.nom }).returning();
        await this.journal.noter(moi.id, { action: 'categorie.creer', cibleType: 'categorie', cibleId: categorie.id, details: { nom: body.nom } }, tx);
        return categorie;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Cette catégorie existe déjà');
      throw error;
    }
  }

  @Patch('categories/:id')
  @Exige('gerer')
  async renommerCategorie(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: categorieSchema }) body: z.infer<typeof categorieSchema>,
  ) {
    try {
      return await this.db.transaction(async (tx) => {
        const [avant] = await tx.select().from(categories).where(eq(categories.id, id));
        if (!avant) throw new NotFoundException('Catégorie introuvable');
        const [categorie] = await tx.update(categories).set({ nom: body.nom }).where(eq(categories.id, id)).returning();
        await this.journal.noter(moi.id, { action: 'categorie.renommer', cibleType: 'categorie', cibleId: id, details: { avant: avant.nom, apres: body.nom } }, tx);
        return categorie;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Cette catégorie existe déjà');
      throw error;
    }
  }

  @Delete('categories/:id')
  @Exige('gerer')
  @HttpCode(204)
  async supprimerCategorie(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.db.transaction(async (tx) => {
      const [supprimee] = await tx.delete(categories).where(eq(categories.id, id)).returning();
      if (!supprimee) throw new NotFoundException('Catégorie introuvable');
      await this.journal.noter(moi.id, { action: 'categorie.supprimer', cibleType: 'categorie', cibleId: id, details: { nom: supprimee.nom } }, tx);
    });
  }
}
