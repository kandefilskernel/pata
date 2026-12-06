import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { aliasedTable, and, asc, count, desc, eq, ilike, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { commandesGroupees, marches, produits, statutCommande, vendeurs, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { motifRecherche } from '../recherche/motif.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard } from './permissions.js';

const commandesSchema = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  statut: z.enum(statutCommande.enumValues).optional(),
  marcheId: z.uuid().optional(),
});
const annulerSchema = z.object({ motif: z.string().trim().min(3).max(300) });

/** Colonnes de la comparaison, et l'expression SQL qui sert à trier sur chacune. */
const TRIS = {
  vendeurs: sql`vendeurs`,
  actifs: sql`actifs`,
  demandes: sql`demandes`,
  satisfaites: sql`part_satisfaites`,
  stocksAJour: sql`part_stocks_a_jour`,
  evolution: sql`demandes - demandes_avant`,
} satisfies Record<string, SQL>;
const comparaisonSchema = pageSchema.extend({
  jours: z.coerce.number().int().min(1).max(365).default(30),
  ville: z.string().trim().max(60).optional(),
  tri: z.enum(Object.keys(TRIS) as [keyof typeof TRIS, ...(keyof typeof TRIS)[]]).default('demandes'),
});

const createurs = aliasedTable(vendeurs, 'createurs');
const grossistes = aliasedTable(vendeurs, 'grossistes');

/** Suivi : marchés comparés entre eux (chiffres agrégés), commandes groupées. */
@Controller('admin')
@UseGuards(PermissionGuard)
export class AdminSuiviController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly journal: JournalService,
  ) {}

  /**
   * Les marchés côte à côte : vendeurs, activité, demandes et leur évolution par rapport à la période
   * précédente de même durée. Une requête par agrégat (grâce aux index), pas une par marché.
   */
  @Get('comparaison')
  @Exige('voir')
  async comparaison(@Query({ schema: comparaisonSchema }) query: z.infer<typeof comparaisonSchema>) {
    const depuis = sql`now() - make_interval(days => ${query.jours})`;
    const avant = sql`now() - make_interval(days => ${query.jours * 2})`;
    const minuit = sql`(date_trunc('day', now() at time zone 'Africa/Lubumbashi') at time zone 'Africa/Lubumbashi')`;
    const filtreVille = query.ville ? sql`where lower(m.ville) = lower(${query.ville})` : sql``;
    const base = sql`
      with v as (
        select marche_id,
               count(*) filter (where nom is not null and not suspendu) as vendeurs,
               count(*) filter (where reseau_actif and not suspendu) as reseau
        from vendeurs group by marche_id
      ), actifs as (
        select v.marche_id, count(distinct v.id) as actifs from vendeurs v
        where exists (select 1 from stocks s where s.vendeur_id = v.id and s.mis_a_jour_le >= now() - interval '7 days')
           or exists (select 1 from demandes d where d.vendeur_id = v.id and d.cree_le >= now() - interval '7 days')
           or exists (select 1 from reponses r where r.vendeur_id = v.id and r.cree_le >= now() - interval '7 days')
        group by v.marche_id
      ), d as (
        select v.marche_id,
               count(*) filter (where d.cree_le >= ${depuis}) as demandes,
               count(*) filter (where d.cree_le >= ${depuis} and d.statut = 'satisfaite') as satisfaites,
               count(*) filter (where d.cree_le < ${depuis}) as demandes_avant
        from demandes d join vendeurs v on v.id = d.vendeur_id
        where d.cree_le >= ${avant} group by v.marche_id
      ), s as (
        select marche_id, count(*) as avec_stock, count(*) filter (where dernier >= ${minuit}) as a_jour
        from (select v.marche_id, max(s.mis_a_jour_le) as dernier from stocks s join vendeurs v on v.id = s.vendeur_id
              group by v.marche_id, v.id) t
        group by marche_id
      ), lignes as (
        select m.id, m.nom, m.ville,
               coalesce(v.vendeurs, 0)::int as vendeurs, coalesce(v.reseau, 0)::int as reseau,
               coalesce(a.actifs, 0)::int as actifs,
               coalesce(d.demandes, 0)::int as demandes, coalesce(d.satisfaites, 0)::int as satisfaites,
               coalesce(d.demandes_avant, 0)::int as demandes_avant,
               case when coalesce(d.demandes, 0) > 0 then round(100.0 * d.satisfaites / d.demandes)::int end as part_satisfaites,
               case when coalesce(s.avec_stock, 0) > 0 then round(100.0 * s.a_jour / s.avec_stock)::int end as part_stocks_a_jour
        from marches m
        left join v on v.marche_id = m.id
        left join actifs a on a.marche_id = m.id
        left join d on d.marche_id = m.id
        left join s on s.marche_id = m.id
        ${filtreVille}
      )`;
    const [elements, [compte]] = await Promise.all([
      this.lignes(sql`${base}
        select id, nom, ville, vendeurs, reseau, actifs, demandes, satisfaites, demandes_avant as "demandesAvant",
               part_satisfaites as "partSatisfaites", part_stocks_a_jour as "partStocksAJour"
        from lignes order by ${TRIS[query.tri]} desc nulls last, nom, id
        limit ${query.taille} offset ${decalage(query)}`),
      this.lignes(sql`select count(*)::int as total from marches m ${filtreVille}`),
    ]);
    return { ...enPage(elements, Number(compte?.total ?? 0), query), jours: query.jours };
  }

  @Get('commandes')
  @Exige('voir')
  async commandes(@Query({ schema: commandesSchema }) query: z.infer<typeof commandesSchema>) {
    const filtre = and(
      query.q ? ilike(produits.nom, motifRecherche(query.q)) : undefined,
      query.statut ? eq(commandesGroupees.statut, query.statut) : undefined,
      query.marcheId ? eq(commandesGroupees.marcheId, query.marcheId) : undefined,
    );
    const [elements, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: commandesGroupees.id,
          produit: produits.nom,
          unite: produits.unite,
          marche: marches.nom,
          createurId: createurs.id,
          createur: createurs.nom,
          grossisteId: grossistes.id,
          grossiste: grossistes.nom,
          statut: commandesGroupees.statut,
          dateLimite: commandesGroupees.dateLimite,
          prixUnitaire: commandesGroupees.prixUnitaire,
          creeLe: commandesGroupees.creeLe,
          participants: sql<number>`(select count(*) from participations p where p.commande_id = ${commandesGroupees.id})`.mapWith(Number),
          quantite: sql<number>`(select coalesce(sum(p.quantite), 0) from participations p where p.commande_id = ${commandesGroupees.id})`.mapWith(Number),
        })
        .from(commandesGroupees)
        .innerJoin(produits, eq(produits.id, commandesGroupees.produitId))
        .innerJoin(marches, eq(marches.id, commandesGroupees.marcheId))
        .innerJoin(createurs, eq(createurs.id, commandesGroupees.createurId))
        .innerJoin(grossistes, eq(grossistes.id, commandesGroupees.grossisteId))
        .where(filtre)
        .orderBy(sql`${commandesGroupees.statut} not in ('ouverte', 'envoyee')`, desc(commandesGroupees.creeLe), asc(commandesGroupees.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db
        .select({ total: count() })
        .from(commandesGroupees)
        .innerJoin(produits, eq(produits.id, commandesGroupees.produitId))
        .where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  /** Annuler une commande abusive (grossiste fantôme, prix trompeur…) : tous les participants sont prévenus. */
  @Post('commandes/:id/annuler')
  @Exige('moderer')
  @HttpCode(200)
  async annuler(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: annulerSchema }) body: z.infer<typeof annulerSchema>,
  ) {
    const commande = await this.db.transaction(async (tx) => {
      const [annulee] = await tx
        .update(commandesGroupees)
        .set({ statut: 'annulee' })
        .where(and(eq(commandesGroupees.id, id), inArray(commandesGroupees.statut, ['ouverte', 'envoyee'])))
        .returning();
      if (!annulee) {
        const [existe] = await tx.select({ id: commandesGroupees.id }).from(commandesGroupees).where(eq(commandesGroupees.id, id));
        if (!existe) throw new NotFoundException('Commande introuvable');
        throw new ConflictException('Cette commande est déjà livrée ou annulée');
      }
      await this.journal.noter(moi.id, { action: 'commande.annuler', cibleType: 'commande', cibleId: id, details: { motif: body.motif } }, tx);
      return annulee;
    });
    await this.file.add(
      MESSAGE.commandeAnnuleeEquipe,
      { commandeId: id },
      { ...OPTIONS_TRAVAIL, jobId: `${MESSAGE.commandeAnnuleeEquipe}-${id}` },
    );
    return { id: commande.id, statut: commande.statut };
  }

  private async lignes(requete: SQL): Promise<Record<string, unknown>[]> {
    const resultat = (await this.db.execute(requete)) as unknown as { rows?: Record<string, unknown>[] };
    return resultat.rows ?? (resultat as unknown as Record<string, unknown>[]);
  }
}
