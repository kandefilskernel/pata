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
import { categories, marches, notes, vendeurs, type Vendeur } from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { Roles, RolesGuard } from './roles.js';
import { TableauService } from './tableau.service.js';

const texte = (max: number) => z.string().trim().min(1).max(max);
const marcheSchema = z.object({ nom: texte(80), ville: texte(60), zone: texte(60).nullable().optional() });
const categorieSchema = z.object({ nom: texte(60) });
const vendeursSchema = z.object({
  q: z.string().trim().max(60).optional(),
  marcheId: z.uuid().optional(),
  aExaminer: z.stringbool().optional(),
});
const modifierVendeurSchema = z
  .object({ role: z.enum(['vendeur', 'grossiste', 'comite', 'admin']), suspendu: z.boolean() })
  .partial();
const tableauSchema = z.object({
  marcheId: z.uuid().optional(),
  jours: z.coerce.number().int().min(1).max(365).default(30),
});

/** Seuil « mauvaises notes répétées » (section 9.4), le même que dans les recommandations. */
const SEUIL_MAUVAISES_NOTES = 3;

/**
 * Administration (section 9.2, module 10) : marchés, catégories, modération — pour l'équipe Pata.
 * Tableaux de bord (section 5.3) : aussi pour le comité de chaque marché, limité à son marché.
 */
@Controller('admin')
@UseGuards(RolesGuard)
export class AdminController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly tableau: TableauService,
    private readonly reputation: ReputationService,
  ) {}

  @Get('moi')
  @Roles('admin', 'comite')
  moi(@CurrentUser() moi: Vendeur) {
    return { id: moi.id, nom: moi.nom, role: moi.role, marcheId: moi.marcheId };
  }

  @Get('marches')
  @Roles('admin', 'comite')
  async marches(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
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
      .where(moi.role === 'comite' ? eq(marches.id, moi.marcheId ?? '00000000-0000-0000-0000-000000000000') : undefined)
      .orderBy(asc(marches.ville), asc(marches.nom));
    return lignes;
  }

  /** Extension à d'autres marchés et villes (sections 5.3 et 12, phase 3). */
  @Post('marches')
  @Roles('admin')
  async creerMarche(@Body({ schema: marcheSchema }) body: z.infer<typeof marcheSchema>) {
    const [marche] = await this.db
      .insert(marches)
      .values({ nom: body.nom, ville: body.ville, zone: body.zone ?? null })
      .returning();
    return marche;
  }

  @Post('categories')
  @Roles('admin')
  async creerCategorie(@Body({ schema: categorieSchema }) body: z.infer<typeof categorieSchema>) {
    try {
      const [categorie] = await this.db.insert(categories).values({ nom: body.nom }).returning();
      return categorie;
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Cette catégorie existe déjà');
      throw error;
    }
  }

  @Delete('categories/:id')
  @Roles('admin')
  @HttpCode(204)
  async supprimerCategorie(@Param('id', { schema: z.uuid() }) id: string) {
    const supprimees = await this.db.delete(categories).where(eq(categories.id, id)).returning({ id: categories.id });
    if (supprimees.length === 0) throw new NotFoundException('Catégorie introuvable');
  }

  /** Modération : recherche de vendeurs, et ceux qui ont des mauvaises notes répétées (section 9.4). */
  @Get('vendeurs')
  @Roles('admin')
  async vendeurs(@Query({ schema: vendeursSchema }) query: z.infer<typeof vendeursSchema>) {
    const mauvaises = this.db
      .select({ cibleId: notes.cibleId, nombre: count().as('nombre') })
      .from(notes)
      .where(sql`${notes.valeur} <= 2`)
      .groupBy(notes.cibleId)
      .as('mauvaises');
    const lignes = await this.db
      .select({ vendeur: vendeurs, marche: marches.nom, mauvaisesNotes: mauvaises.nombre })
      .from(vendeurs)
      .leftJoin(marches, eq(marches.id, vendeurs.marcheId))
      .leftJoin(mauvaises, eq(mauvaises.cibleId, vendeurs.id))
      .where(
        and(
          query.q ? or(ilike(vendeurs.nom, motifRecherche(query.q)), ilike(vendeurs.telephone, motifRecherche(query.q))) : undefined,
          query.marcheId ? eq(vendeurs.marcheId, query.marcheId) : undefined,
          query.aExaminer ? sql`${mauvaises.nombre} >= ${SEUIL_MAUVAISES_NOTES}` : undefined,
        ),
      )
      .orderBy(sql`${mauvaises.nombre} desc nulls last`, asc(vendeurs.nom))
      .limit(100);
    const reputations = await this.reputation.de(lignes.map((l) => l.vendeur.id));
    return lignes.map(({ vendeur: v, marche, mauvaisesNotes }) => ({
      id: v.id,
      nom: v.nom,
      telephone: v.telephone,
      marche,
      categoriePrincipale: v.categoriePrincipale,
      role: v.role,
      suspendu: v.suspendu,
      moyenne: reputations.get(v.id)?.moyenne ?? null,
      nombreNotes: reputations.get(v.id)?.nombreNotes ?? 0,
      mauvaisesNotes: mauvaisesNotes ?? 0,
      aExaminer: (mauvaisesNotes ?? 0) >= SEUIL_MAUVAISES_NOTES,
    }));
  }

  /** Suspendre ou réactiver un compte (section 11), changer son rôle (grossiste, comité…). */
  @Patch('vendeurs/:id')
  @Roles('admin')
  async modifierVendeur(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: modifierVendeurSchema }) body: z.infer<typeof modifierVendeurSchema>,
  ) {
    if (id === moi.id && (body.suspendu || (body.role && body.role !== 'admin'))) {
      throw new BadRequestException('Vous ne pouvez pas vous suspendre ni retirer votre propre rôle');
    }
    const [vendeur] = await this.db.update(vendeurs).set(body).where(eq(vendeurs.id, id)).returning();
    if (!vendeur) throw new NotFoundException('Vendeur introuvable');
    return { id: vendeur.id, role: vendeur.role, suspendu: vendeur.suspendu };
  }

  @Get('tableau')
  @Roles('admin', 'comite')
  tableauDeBord(@CurrentUser() moi: Vendeur, @Query({ schema: tableauSchema }) query: z.infer<typeof tableauSchema>) {
    // Le comité de marché ne voit que son marché.
    const marcheId = moi.role === 'comite' ? moi.marcheId : (query.marcheId ?? moi.marcheId);
    if (!marcheId) throw new BadRequestException('Choisissez un marché');
    if (moi.role === 'comite' && query.marcheId && query.marcheId !== moi.marcheId) {
      throw new ForbiddenException('Accès limité à votre marché');
    }
    return this.tableau.pour(marcheId, query.jours);
  }
}
