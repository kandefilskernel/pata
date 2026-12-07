import { Controller, Delete, Get, HttpCode, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { aliasedTable, and, asc, count, desc, eq, ilike, like, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  demandes,
  journalAdmin,
  likelembas,
  marches,
  membresLikelemba,
  paiementsLikelemba,
  produits,
  statutDemande,
  stocks,
  vendeurs,
  type Vendeur,
} from '../db/schema.js';
import { motifRecherche } from '../recherche/motif.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { PhotosService } from './photos.service.js';
import { Exige, PermissionGuard } from './permissions.js';

const demandesSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  statut: z.enum(statutDemande.enumValues).optional(),
  marcheId: z.uuid().optional(),
  vendeurId: z.uuid().optional(),
  avecPhoto: z.stringbool().optional(),
});
const TYPES_PHOTO = ['stock', 'demande', 'etal'] as const;
type TypePhoto = (typeof TYPES_PHOTO)[number];
const photosSchema = pageSchema.extend({
  type: z.enum(TYPES_PHOTO).optional(),
  marcheId: z.uuid().optional(),
});
const likelembasSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  marcheId: z.uuid().optional(),
  aLitige: z.stringbool().optional(),
});
const journalSchema = pageSchema.extend({
  action: z.string().trim().max(60).optional(),
  adminId: z.uuid().optional(),
  cibleId: z.string().trim().max(60).optional(),
});

/** Paiements contestés d'une likelemba, pour signaler les groupes à regarder. */
const litiges = sql<number>`(select count(*) from paiements_likelemba p where p.likelemba_id = "likelembas"."id" and p.statut = 'conteste')`.mapWith(Number);

/**
 * Ce qui se passe dans les marchés : demandes, photos à modérer, likelembas (en lecture seule :
 * Pata note, il ne tranche pas les litiges d'argent) et journal de l'administration.
 */
@Controller('admin')
@UseGuards(PermissionGuard)
export class AdminActiviteController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly journal: JournalService,
    private readonly servicePhotos: PhotosService,
  ) {}

  @Get('demandes')
  @Exige('voir')
  async demandes(@Query({ schema: demandesSchema }) query: z.infer<typeof demandesSchema>) {
    const filtre = and(
      query.q ? ilike(produits.nom, motifRecherche(query.q)) : undefined,
      query.statut ? eq(demandes.statut, query.statut) : undefined,
      query.marcheId ? eq(vendeurs.marcheId, query.marcheId) : undefined,
      query.vendeurId ? eq(demandes.vendeurId, query.vendeurId) : undefined,
      query.avecPhoto ? sql`${demandes.photoArticle} is not null` : undefined,
    );
    const depuis = this.db
      .select({
        id: demandes.id,
        produit: produits.nom,
        vendeurId: vendeurs.id,
        vendeur: vendeurs.nom,
        marche: marches.nom,
        statut: demandes.statut,
        diffuseeAuReseau: demandes.diffuseeAuReseau,
        photo: demandes.photoArticle,
        creeLe: demandes.creeLe,
        reponsesOui: sql<number>`(select count(*) from reponses r where r.demande_id = ${demandes.id} and r.disponible)`.mapWith(Number),
      })
      .from(demandes)
      .innerJoin(produits, eq(produits.id, demandes.produitId))
      .innerJoin(vendeurs, eq(vendeurs.id, demandes.vendeurId))
      .leftJoin(marches, eq(marches.id, vendeurs.marcheId));
    const [elements, [{ total }]] = await Promise.all([
      depuis.where(filtre).orderBy(desc(demandes.creeLe), asc(demandes.id)).limit(query.taille).offset(decalage(query)),
      this.db
        .select({ total: count() })
        .from(demandes)
        .innerJoin(produits, eq(produits.id, demandes.produitId))
        .innerJoin(vendeurs, eq(vendeurs.id, demandes.vendeurId))
        .where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  /** Toutes les photos envoyées par les vendeuses (article en stock, article demandé, étal), les plus récentes d'abord. */
  @Get('photos')
  @Exige('voir')
  async photos(@Query({ schema: photosSchema }) query: z.infer<typeof photosSchema>) {
    // Mêmes noms de colonnes dans chaque branche : une seule peut être choisie (filtre par type).
    const colonnes = sql.raw(`type, id, url, produit, "vendeurId", vendeur, "marcheId", date`);
    const branches: Record<TypePhoto, SQL> = {
      stock: sql`select 'stock', s.id::text, s.photo, p.nom, v.id, v.nom, v.marche_id, s.mis_a_jour_le
                 from stocks s join produits p on p.id = s.produit_id join vendeurs v on v.id = s.vendeur_id
                 where s.photo is not null`,
      demande: sql`select 'demande', d.id::text, d.photo_article, p.nom, v.id, v.nom, v.marche_id, d.cree_le
                   from demandes d join produits p on p.id = d.produit_id join vendeurs v on v.id = d.vendeur_id
                   where d.photo_article is not null`,
      etal: sql`select 'etal', v.id::text, v.photo_etal, null::text, v.id, v.nom, v.marche_id, v.cree_le
                from vendeurs v where v.photo_etal is not null`,
    };
    const choisies = (query.type ? [query.type] : TYPES_PHOTO).map((t) => branches[t]);
    const toutes = sql`(${sql.join(choisies, sql` union all `)}) as photos(${colonnes})`;
    const filtre = query.marcheId ? sql`where "marcheId" = ${query.marcheId}` : sql``;

    const [elements, [compte]] = await Promise.all([
      this.lignes(sql`select * from ${toutes} ${filtre} order by date desc, id limit ${query.taille} offset ${decalage(query)}`),
      this.lignes(sql`select count(*)::int as total from ${toutes} ${filtre}`),
    ]);
    return enPage(elements, Number(compte?.total ?? 0), query);
  }

  /** Retire une photo (choquante, sans rapport…) : elle disparaît de l'app et du disque si plus rien ne la montre. */
  @Delete('photos/:type/:id')
  @Exige('moderer')
  @HttpCode(204)
  async retirerPhoto(
    @CurrentUser() moi: Vendeur,
    @Param('type', { schema: z.enum(TYPES_PHOTO) }) type: TypePhoto,
    @Param('id', { schema: z.uuid() }) id: string,
  ) {
    const url = await this.db.transaction(async (tx) => {
      const lire = {
        stock: () => tx.select({ url: stocks.photo, vendeurId: stocks.vendeurId }).from(stocks).where(eq(stocks.id, id)).for('update'),
        demande: () =>
          tx.select({ url: demandes.photoArticle, vendeurId: demandes.vendeurId }).from(demandes).where(eq(demandes.id, id)).for('update'),
        etal: () => tx.select({ url: vendeurs.photoEtal, vendeurId: vendeurs.id }).from(vendeurs).where(eq(vendeurs.id, id)).for('update'),
      }[type];
      const [retiree] = await lire();
      if (!retiree?.url) throw new NotFoundException('Photo introuvable');
      if (type === 'stock') await tx.update(stocks).set({ photo: null }).where(eq(stocks.id, id));
      else if (type === 'demande') await tx.update(demandes).set({ photoArticle: null }).where(eq(demandes.id, id));
      else await tx.update(vendeurs).set({ photoEtal: null }).where(eq(vendeurs.id, id));
      await this.journal.noter(
        moi.id,
        { action: 'photo.retirer', cibleType: type, cibleId: id, details: { url: retiree.url, vendeurId: retiree.vendeurId } },
        tx,
      );
      return retiree.url;
    });

    // Le même fichier peut servir ailleurs (photo reprise d'un stock dans une demande) : on ne l'efface qu'orphelin.
    await this.servicePhotos.effacerSiOrpheline(url);
  }

  @Get('likelembas')
  @Exige('voir')
  async likelembas(@Query({ schema: likelembasSchema }) query: z.infer<typeof likelembasSchema>) {
    const filtre = and(
      query.q ? or(ilike(likelembas.nom, motifRecherche(query.q)), ilike(vendeurs.nom, motifRecherche(query.q))) : undefined,
      query.marcheId ? eq(vendeurs.marcheId, query.marcheId) : undefined,
      query.aLitige ? sql`${litiges} > 0` : undefined,
    );
    const [elements, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: likelembas.id,
          nom: likelembas.nom,
          organisatrice: vendeurs.nom,
          organisatriceId: vendeurs.id,
          montant: likelembas.montant,
          devise: likelembas.devise,
          frequence: likelembas.frequence,
          debut: likelembas.debut,
          creeLe: likelembas.creeLe,
          membres: sql<number>`(select count(*) from membres_likelemba m where m.likelemba_id = "likelembas"."id")`.mapWith(Number),
          litiges,
        })
        .from(likelembas)
        .innerJoin(vendeurs, eq(vendeurs.id, likelembas.createurId))
        .where(filtre)
        .orderBy(desc(litiges), desc(likelembas.creeLe), asc(likelembas.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db.select({ total: count() }).from(likelembas).innerJoin(vendeurs, eq(vendeurs.id, likelembas.createurId)).where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  /** Détail d'une likelemba : membres et paiements. Sans les secrets (clé des codes espèces, empreinte des SMS, numéros). */
  @Get('likelembas/:id')
  @Exige('voir')
  async likelemba(@Param('id', { schema: z.uuid() }) id: string) {
    const [groupe] = await this.db
      .select({
        id: likelembas.id,
        nom: likelembas.nom,
        organisatrice: vendeurs.nom,
        montant: likelembas.montant,
        devise: likelembas.devise,
        frequence: likelembas.frequence,
        debut: likelembas.debut,
        regles: likelembas.regles,
        ordreTire: likelembas.ordreTire,
        amendeParJour: likelembas.amendeParJour,
        caisseSociale: likelembas.caisseSociale,
        cycle: likelembas.cycle,
        creeLe: likelembas.creeLe,
      })
      .from(likelembas)
      .innerJoin(vendeurs, eq(vendeurs.id, likelembas.createurId))
      .where(eq(likelembas.id, id));
    if (!groupe) throw new NotFoundException('Likelemba introuvable');

    const payeur = aliasedTable(vendeurs, 'payeur');
    const receveur = aliasedTable(vendeurs, 'receveur');
    const [membres, paiements] = await Promise.all([
      this.db
        .select({
          vendeurId: vendeurs.id,
          nom: vendeurs.nom,
          telephone: vendeurs.telephone,
          ordre: membresLikelemba.ordre,
          demiParts: membresLikelemba.demiParts,
          // Ses tours (deux avec deux parts) ; une demi-part partage le sien avec une autre.
          tours: sql<number[]>`array(select t.tour from tours_likelemba t where t.likelemba_id = ${membresLikelemba.likelembaId} and t.vendeur_id = ${membresLikelemba.vendeurId} order by t.tour)`,
          reglesAcceptees: sql<boolean>`${membresLikelemba.reglesAccepteesLe} is not null`,
        })
        .from(membresLikelemba)
        .innerJoin(vendeurs, eq(vendeurs.id, membresLikelemba.vendeurId))
        .where(eq(membresLikelemba.likelembaId, id))
        .orderBy(asc(membresLikelemba.ordre)),
      this.db
        .select({
          id: paiementsLikelemba.id,
          tour: paiementsLikelemba.tour,
          payeur: payeur.nom,
          receveur: receveur.nom,
          montant: paiementsLikelemba.montant,
          devise: paiementsLikelemba.devise,
          mode: paiementsLikelemba.mode,
          operateur: paiementsLikelemba.operateur,
          statut: paiementsLikelemba.statut,
          codeEchoue: paiementsLikelemba.codeEchoue,
          motifLitige: paiementsLikelemba.motifLitige,
          creeLe: paiementsLikelemba.creeLe,
        })
        .from(paiementsLikelemba)
        .innerJoin(payeur, eq(payeur.id, paiementsLikelemba.payeurId))
        .innerJoin(receveur, eq(receveur.id, paiementsLikelemba.receveurId))
        .where(eq(paiementsLikelemba.likelembaId, id))
        .orderBy(desc(paiementsLikelemba.tour), desc(paiementsLikelemba.creeLe))
        .limit(200),
    ]);
    return { ...groupe, membres, paiements };
  }

  /** Journal de l'administration, le plus récent d'abord. */
  @Get('journal')
  @Exige('gerer')
  async journalAdmin(@Query({ schema: journalSchema }) query: z.infer<typeof journalSchema>) {
    const filtre = and(
      query.action ? like(journalAdmin.action, `${query.action.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined,
      query.adminId ? eq(journalAdmin.adminId, query.adminId) : undefined,
      query.cibleId ? eq(journalAdmin.cibleId, query.cibleId) : undefined,
    );
    const [elements, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: journalAdmin.id,
          adminId: journalAdmin.adminId,
          admin: vendeurs.nom,
          action: journalAdmin.action,
          cibleType: journalAdmin.cibleType,
          cibleId: journalAdmin.cibleId,
          details: journalAdmin.details,
          creeLe: journalAdmin.creeLe,
        })
        .from(journalAdmin)
        .leftJoin(vendeurs, eq(vendeurs.id, journalAdmin.adminId))
        .where(filtre)
        .orderBy(desc(journalAdmin.creeLe), desc(journalAdmin.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db.select({ total: count() }).from(journalAdmin).where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  private async lignes(requete: SQL): Promise<Record<string, unknown>[]> {
    const resultat = (await this.db.execute(requete)) as unknown as { rows?: Record<string, unknown>[] };
    return resultat.rows ?? (resultat as unknown as Record<string, unknown>[]);
  }
}
