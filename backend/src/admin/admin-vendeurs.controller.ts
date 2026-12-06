import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  demandes,
  marches,
  membresLikelemba,
  niveauAdmin,
  notes,
  produits,
  role,
  stocks,
  vendeurs,
  type NiveauAdmin,
  type Role,
  type Vendeur,
} from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard, peut } from './permissions.js';

/** Seuil « mauvaises notes répétées » (section 9.4), le même que dans les recommandations. */
export const SEUIL_MAUVAISES_NOTES = 3;

const listerSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  marcheId: z.uuid().optional(),
  role: z.enum(role.enumValues).optional(),
  suspendu: z.stringbool().optional(),
  aExaminer: z.stringbool().optional(),
  tri: z.enum(['mauvaisesNotes', 'nom', 'recents']).default('mauvaisesNotes'),
});
const modifierSchema = z
  .object({
    role: z.enum(role.enumValues),
    niveauAdmin: z.enum(niveauAdmin.enumValues).nullable(),
    suspendu: z.boolean(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Rien à modifier');

export type Modification = z.infer<typeof modifierSchema>;

/**
 * Règles d'un changement de compte, sans la base : renvoie ce qu'il faut enregistrer.
 * - suspendre demande « moderer » ; un compte de l'équipe ne se suspend qu'avec « gerer » ;
 * - le rôle et le niveau demandent « gerer » ; le niveau n'existe que pour l'équipe (rôle admin) ;
 * - personne ne se suspend ni ne change son propre rôle ou niveau.
 */
export function appliquerModification(
  moi: Pick<Vendeur, 'id' | 'role' | 'niveauAdmin'>,
  cible: Pick<Vendeur, 'id' | 'role' | 'niveauAdmin'>,
  body: Modification,
): { role?: Role; niveauAdmin?: NiveauAdmin | null; suspendu?: boolean } {
  const changeRole = body.role !== undefined || body.niveauAdmin !== undefined;
  if (cible.id === moi.id && (changeRole || body.suspendu !== undefined)) {
    throw new BadRequestException('Vous ne pouvez pas vous suspendre ni changer votre propre rôle');
  }
  if (changeRole && !peut(moi, 'gerer')) throw new ForbiddenException('Changer un rôle demande le niveau « total »');
  if (body.suspendu !== undefined && cible.role === 'admin' && !peut(moi, 'gerer')) {
    throw new ForbiddenException('Suspendre un membre de l’équipe demande le niveau « total »');
  }

  const changements: { role?: Role; niveauAdmin?: NiveauAdmin | null; suspendu?: boolean } = {};
  if (body.suspendu !== undefined) changements.suspendu = body.suspendu;
  if (changeRole) {
    const nouveauRole = body.role ?? cible.role;
    if (nouveauRole !== 'admin' && body.niveauAdmin) {
      throw new BadRequestException('Le niveau ne concerne que l’équipe Pata');
    }
    changements.role = nouveauRole;
    changements.niveauAdmin = nouveauRole === 'admin' ? (body.niveauAdmin ?? cible.niveauAdmin ?? 'lecture') : null;
  }
  return changements;
}

/** Vendeurs : recherche page par page, fiche détaillée, suspension (section 11), rôles. */
@Controller('admin/vendeurs')
@UseGuards(PermissionGuard)
export class AdminVendeursController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reputation: ReputationService,
    private readonly journal: JournalService,
  ) {}

  @Get()
  @Exige('voir')
  async lister(@Query({ schema: listerSchema }) query: z.infer<typeof listerSchema>) {
    const mauvaises = this.db
      .select({ cibleId: notes.cibleId, nombre: count().as('nombre') })
      .from(notes)
      .where(sql`${notes.valeur} <= 2`)
      .groupBy(notes.cibleId)
      .as('mauvaises');
    const filtre = and(
      query.q ? or(ilike(vendeurs.nom, motifRecherche(query.q)), ilike(vendeurs.telephone, motifRecherche(query.q))) : undefined,
      query.marcheId ? eq(vendeurs.marcheId, query.marcheId) : undefined,
      query.role ? eq(vendeurs.role, query.role) : undefined,
      query.suspendu !== undefined ? eq(vendeurs.suspendu, query.suspendu) : undefined,
      query.aExaminer ? sql`${mauvaises.nombre} >= ${SEUIL_MAUVAISES_NOTES}` : undefined,
    );
    const tri = {
      mauvaisesNotes: [sql`${mauvaises.nombre} desc nulls last`, asc(vendeurs.nom)],
      nom: [sql`${vendeurs.nom} asc nulls last`],
      recents: [desc(vendeurs.creeLe)],
    }[query.tri];

    const [lignes, [{ total }]] = await Promise.all([
      this.db
        .select({ vendeur: vendeurs, marche: marches.nom, mauvaisesNotes: mauvaises.nombre })
        .from(vendeurs)
        .leftJoin(marches, eq(marches.id, vendeurs.marcheId))
        .leftJoin(mauvaises, eq(mauvaises.cibleId, vendeurs.id))
        .where(filtre)
        .orderBy(...tri, asc(vendeurs.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db
        .select({ total: count() })
        .from(vendeurs)
        .leftJoin(mauvaises, eq(mauvaises.cibleId, vendeurs.id))
        .where(filtre),
    ]);
    const reputations = await this.reputation.de(lignes.map((l) => l.vendeur.id));
    const elements = lignes.map(({ vendeur: v, marche, mauvaisesNotes }) => ({
      id: v.id,
      nom: v.nom,
      telephone: v.telephone,
      marche,
      marcheId: v.marcheId,
      categoriePrincipale: v.categoriePrincipale,
      role: v.role,
      niveauAdmin: v.niveauAdmin,
      suspendu: v.suspendu,
      reseauActif: v.reseauActif,
      creeLe: v.creeLe,
      moyenne: reputations.get(v.id)?.moyenne ?? null,
      nombreNotes: reputations.get(v.id)?.nombreNotes ?? 0,
      mauvaisesNotes: mauvaisesNotes ?? 0,
      aExaminer: (mauvaisesNotes ?? 0) >= SEUIL_MAUVAISES_NOTES,
    }));
    return enPage(elements, total, query);
  }

  /** Fiche d'un vendeur : profil, stock, demandes et notes récentes. Pas son carnet (crédits, caisse) : il est privé. */
  @Get(':id')
  @Exige('voir')
  async fiche(@Param('id', { schema: z.uuid() }) id: string) {
    const [ligne] = await this.db
      .select({ vendeur: vendeurs, marche: marches.nom })
      .from(vendeurs)
      .leftJoin(marches, eq(marches.id, vendeurs.marcheId))
      .where(eq(vendeurs.id, id));
    if (!ligne) throw new NotFoundException('Vendeur introuvable');
    const v = ligne.vendeur;

    const [stock, dernieresDemandes, notesRecues, [{ likelembas }], reputations] = await Promise.all([
      this.db
        .select({ produit: produits.nom, etat: stocks.etat, prixIndicatif: stocks.prixIndicatif, photo: stocks.photo, misAJourLe: stocks.misAJourLe })
        .from(stocks)
        .innerJoin(produits, eq(produits.id, stocks.produitId))
        .where(eq(stocks.vendeurId, id))
        .orderBy(desc(stocks.misAJourLe))
        .limit(100),
      this.db
        .select({ id: demandes.id, produit: produits.nom, statut: demandes.statut, photo: demandes.photoArticle, creeLe: demandes.creeLe })
        .from(demandes)
        .innerJoin(produits, eq(produits.id, demandes.produitId))
        .where(eq(demandes.vendeurId, id))
        .orderBy(desc(demandes.creeLe))
        .limit(20),
      this.db
        .select({ valeur: notes.valeur, commentaire: notes.commentaire, auteur: vendeurs.nom, creeLe: notes.creeLe })
        .from(notes)
        .innerJoin(vendeurs, eq(vendeurs.id, notes.auteurId))
        .where(eq(notes.cibleId, id))
        .orderBy(desc(notes.creeLe))
        .limit(20),
      this.db.select({ likelembas: count() }).from(membresLikelemba).where(eq(membresLikelemba.vendeurId, id)),
      this.reputation.de([id]),
    ]);

    return {
      id: v.id,
      nom: v.nom,
      telephone: v.telephone,
      marche: ligne.marche,
      marcheId: v.marcheId,
      categoriePrincipale: v.categoriePrincipale,
      emplacement: v.emplacement,
      photoEtal: v.photoEtal,
      langue: v.langue,
      reseauActif: v.reseauActif,
      heuresOuverture: v.heuresOuverture,
      role: v.role,
      niveauAdmin: v.niveauAdmin,
      suspendu: v.suspendu,
      creeLe: v.creeLe,
      reputation: reputations.get(id) ?? null,
      likelembas,
      stock,
      demandes: dernieresDemandes,
      notes: notesRecues,
    };
  }

  /** Suspendre ou réactiver un compte (section 11), changer son rôle ou son niveau dans l'équipe. */
  @Patch(':id')
  @Exige('moderer')
  async modifier(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: modifierSchema }) body: Modification,
  ) {
    return this.db.transaction(async (tx) => {
      const [cible] = await tx.select().from(vendeurs).where(eq(vendeurs.id, id)).for('update');
      if (!cible) throw new NotFoundException('Vendeur introuvable');
      const changements = appliquerModification(moi, cible, body);
      const [vendeur] = await tx.update(vendeurs).set(changements).where(eq(vendeurs.id, id)).returning();
      const action = changements.suspendu === undefined ? 'vendeur.role' : changements.suspendu ? 'vendeur.suspendre' : 'vendeur.reactiver';
      await this.journal.noter(
        moi.id,
        {
          action,
          cibleType: 'vendeur',
          cibleId: id,
          details: {
            nom: cible.nom,
            avant: { role: cible.role, niveauAdmin: cible.niveauAdmin, suspendu: cible.suspendu },
            apres: changements,
          },
        },
        tx,
      );
      return { id: vendeur.id, role: vendeur.role, niveauAdmin: vendeur.niveauAdmin, suspendu: vendeur.suspendu };
    });
  }
}
