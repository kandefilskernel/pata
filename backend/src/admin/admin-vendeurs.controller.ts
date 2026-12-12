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
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  demandes,
  marches,
  membresLikelemba,
  metier,
  niveauAdmin,
  notes,
  produits,
  role,
  signalements,
  stocks,
  vendeurs,
  type NiveauAdmin,
  type Role,
  type Vendeur,
} from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { LikelembasService } from '../carnet/likelembas.service.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard, peut } from './permissions.js';

/** Seuil « mauvaises notes répétées » (section 9.4), le même que dans les recommandations. */
export const SEUIL_MAUVAISES_NOTES = 3;

const listerSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  marcheId: z.uuid().optional(),
  role: z.enum(role.enumValues).optional(),
  metier: z.enum(metier.enumValues).optional(),
  suspendu: z.stringbool().optional(),
  aExaminer: z.stringbool().optional(),
  // incomplet : inscription pas finie (sans nom, ou sans marché pour un vendeur, sans ville pour les autres métiers) ; inactif : rien fait depuis joursInactif jours.
  etat: z.enum(['incomplet', 'inactif']).optional(),
  joursInactif: z.coerce.number().int().min(1).max(365).default(14),
  tri: z.enum(['mauvaisesNotes', 'nom', 'recents', 'inactifs']).default('mauvaisesNotes'),
});
const modifierSchema = z
  .object({
    role: z.enum(role.enumValues),
    // « super » ne se donne pas depuis la page : seulement en ligne de commande.
    niveauAdmin: z.enum(niveauAdmin.enumValues.filter((n) => n !== 'super') as ['lecture', 'moderation', 'total']).nullable(),
    suspendu: z.boolean(),
    // Avec suspendu: true. Sans durée : jusqu'à nouvel ordre.
    suspenduJours: z.number().int().min(1).max(365).nullable(),
    motifSuspension: z.string().trim().min(1).max(300).nullable(),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Rien à modifier')
  .refine((b) => b.suspendu === true || (b.suspenduJours == null && b.motifSuspension == null), {
    message: 'La durée et le motif vont avec une suspension',
  });

export type Modification = z.infer<typeof modifierSchema>;
type Changements = {
  role?: Role;
  niveauAdmin?: NiveauAdmin | null;
  suspendu?: boolean;
  suspenduJusquA?: Date | null;
  motifSuspension?: string | null;
};

const JOUR_MS = 24 * 60 * 60_000;

/** Date de la dernière chose faite dans Pata : stock mis à jour, demande lancée, réponse donnée. */
const derniereActivite = sql<Date | null>`greatest(
  (select max(s.mis_a_jour_le) from stocks s where s.vendeur_id = ${vendeurs.id}),
  (select max(d.cree_le) from demandes d where d.vendeur_id = ${vendeurs.id}),
  (select max(r.cree_le) from reponses r where r.vendeur_id = ${vendeurs.id}))`;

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
  maintenant = new Date(),
): Changements {
  const changeRole = body.role !== undefined || body.niveauAdmin !== undefined;
  if (cible.id === moi.id && (changeRole || body.suspendu !== undefined)) {
    throw new BadRequestException('Vous ne pouvez pas vous suspendre ni changer votre propre rôle');
  }
  if (cible.niveauAdmin === 'super' && (changeRole || body.suspendu !== undefined)) {
    throw new ForbiddenException('Ce compte ne se modifie pas depuis la page');
  }
  if (changeRole && !peut(moi, 'gerer')) throw new ForbiddenException('Changer un rôle demande le niveau « total »');
  if (body.suspendu !== undefined && cible.role === 'admin' && !peut(moi, 'gerer')) {
    throw new ForbiddenException('Suspendre un membre de l’équipe demande le niveau « total »');
  }

  const changements: Changements = {};
  if (body.suspendu !== undefined) {
    changements.suspendu = body.suspendu;
    changements.suspenduJusquA = body.suspendu && body.suspenduJours ? new Date(maintenant.getTime() + body.suspenduJours * JOUR_MS) : null;
    changements.motifSuspension = body.suspendu ? (body.motifSuspension ?? null) : null;
  }
  if (changeRole) {
    const nouveauRole = body.role ?? cible.role;
    if (nouveauRole !== 'admin' && body.niveauAdmin) {
      throw new BadRequestException('Le niveau ne concerne que l’équipe Pata Leo');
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
    private readonly likelembasService: LikelembasService,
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
      query.metier ? eq(vendeurs.metier, query.metier) : undefined,
      query.suspendu !== undefined ? eq(vendeurs.suspendu, query.suspendu) : undefined,
      query.aExaminer ? sql`${mauvaises.nombre} >= ${SEUIL_MAUVAISES_NOTES}` : undefined,
      query.etat === 'incomplet'
        ? or(
            isNull(vendeurs.nom),
            and(eq(vendeurs.metier, 'vendeur'), isNull(vendeurs.marcheId)),
            and(ne(vendeurs.metier, 'vendeur'), isNull(vendeurs.ville)),
          )
        : undefined,
      query.etat === 'inactif'
        ? and(
            isNotNull(vendeurs.nom),
            sql`${vendeurs.creeLe} < now() - make_interval(days => ${query.joursInactif})`,
            sql`coalesce(${derniereActivite}, '-infinity') < now() - make_interval(days => ${query.joursInactif})`,
          )
        : undefined,
    );
    const tri = {
      mauvaisesNotes: [sql`${mauvaises.nombre} desc nulls last`, asc(vendeurs.nom)],
      nom: [sql`${vendeurs.nom} asc nulls last`],
      recents: [desc(vendeurs.creeLe)],
      inactifs: [sql`${derniereActivite} asc nulls first`, desc(vendeurs.creeLe)],
    }[query.tri];

    const [lignes, [{ total }]] = await Promise.all([
      this.db
        .select({ vendeur: vendeurs, marche: marches.nom, mauvaisesNotes: mauvaises.nombre, derniereActivite })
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
    const elements = lignes.map(({ vendeur: v, marche, mauvaisesNotes, derniereActivite: activite }) => ({
      id: v.id,
      nom: v.nom,
      telephone: v.telephone,
      marche,
      marcheId: v.marcheId,
      categoriePrincipale: v.categoriePrincipale,
      metier: v.metier,
      ville: v.ville,
      role: v.role,
      niveauAdmin: v.niveauAdmin,
      suspendu: v.suspendu,
      suspenduJusquA: v.suspenduJusquA,
      reseauActif: v.reseauActif,
      creeLe: v.creeLe,
      derniereActivite: activite,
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

    const [stock, dernieresDemandes, notesRecues, [{ likelembas }], reputations, [{ signalements: signales }], [activite], scores] = await Promise.all([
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
      this.db
        .select({ signalements: count() })
        .from(signalements)
        .where(and(eq(signalements.vendeurId, id), eq(signalements.statut, 'ouvert'))),
      this.db.select({ derniereActivite }).from(vendeurs).where(eq(vendeurs.id, id)),
      this.likelembasService.fiabilites([id]),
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
      metier: v.metier,
      ville: v.ville,
      role: v.role,
      niveauAdmin: v.niveauAdmin,
      suspendu: v.suspendu,
      suspenduJusquA: v.suspenduJusquA,
      motifSuspension: v.motifSuspension,
      creeLe: v.creeLe,
      derniereActivite: activite?.derniereActivite ?? null,
      signalementsOuverts: signales,
      reputation: reputations.get(id) ?? null,
      likelembas,
      scoreTontine: scores.get(id) ?? null,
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
            avant: { role: cible.role, niveauAdmin: cible.niveauAdmin, suspendu: cible.suspendu, suspenduJusquA: cible.suspenduJusquA },
            apres: changements,
          },
        },
        tx,
      );
      return {
        id: vendeur.id,
        role: vendeur.role,
        niveauAdmin: vendeur.niveauAdmin,
        suspendu: vendeur.suspendu,
        suspenduJusquA: vendeur.suspenduJusquA,
        motifSuspension: vendeur.motifSuspension,
      };
    });
  }
}
