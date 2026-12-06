import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/database.js';

/**
 * Tableaux de bord de la demande par marché et par produit (section 5.3), avec les indicateurs
 * de réussite de la section 13 que les données permettent déjà de mesurer.
 * Uniquement des chiffres agrégés : aucun nom ni téléphone (section 8, « données agrégées »).
 */
@Injectable()
export class TableauService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** marcheId null : tous les marchés ensemble (équipe Pata seulement). */
  async pour(marcheId: string | null, jours: number) {
    const depuis = sql`now() - make_interval(days => ${jours})`;
    // Minuit à Lubumbashi (UTC+2), pour « stock mis à jour aujourd'hui ».
    const minuit = sql`(date_trunc('day', now() at time zone 'Africa/Lubumbashi') at time zone 'Africa/Lubumbashi')`;
    const duMarche = marcheId ? sql`v.marche_id = ${marcheId}` : sql`true`;
    const commandesDuMarche = marcheId ? sql`c.marche_id = ${marcheId}` : sql`true`;

    const [chiffres] = await this.lignes(sql`
      select
        (select count(*) from vendeurs v where ${duMarche} and v.nom is not null and not v.suspendu)::int as "vendeursInscrits",
        (select count(*) from vendeurs v where ${duMarche} and v.reseau_actif and not v.suspendu)::int as "reseauActif",
        (select count(distinct v.id) from vendeurs v
           where ${duMarche} and (
             exists (select 1 from stocks s where s.vendeur_id = v.id and s.mis_a_jour_le >= now() - interval '7 days')
             or exists (select 1 from demandes d where d.vendeur_id = v.id and d.cree_le >= now() - interval '7 days')
             or exists (select 1 from reponses r where r.vendeur_id = v.id and r.cree_le >= now() - interval '7 days')
           ))::int as "vendeursActifsSemaine",
        (select count(*) from (select s.vendeur_id from stocks s join vendeurs v on v.id = s.vendeur_id
           where ${duMarche} group by s.vendeur_id) t)::int as "vendeursAvecStock",
        (select count(*) from (select s.vendeur_id from stocks s join vendeurs v on v.id = s.vendeur_id
           where ${duMarche} group by s.vendeur_id having max(s.mis_a_jour_le) >= ${minuit}) t)::int as "stocksAJourAujourdhui",
        (select count(*) from demandes d join vendeurs v on v.id = d.vendeur_id where ${duMarche} and d.cree_le >= ${depuis})::int as "demandes",
        (select count(*) from demandes d join vendeurs v on v.id = d.vendeur_id
           where ${duMarche} and d.cree_le >= ${depuis} and d.statut = 'satisfaite')::int as "demandesSatisfaites",
        (select count(*) from reponses r join vendeurs v on v.id = r.vendeur_id
           where ${duMarche} and r.cree_le >= ${depuis} and r.disponible)::int as "reponsesOui",
        (select count(*) from recommandations rc join vendeurs v on v.id = rc.vendeur_source_id
           where ${duMarche} and rc.cree_le >= ${depuis} and rc.confirmee)::int as "ventesSauvees",
        (select round(avg(n.valeur)::numeric, 1) from notes n join vendeurs v on v.id = n.cible_id where ${duMarche})::float as "noteMoyenne",
        (select count(*) from commandes_groupees c where ${commandesDuMarche} and c.cree_le >= ${depuis})::int as "commandesGroupees"
    `);

    const produitsDemandes = await this.lignes(sql`
      select p.nom as produit, count(*)::int as demandes,
             count(*) filter (where d.statut = 'satisfaite')::int as satisfaites
      from demandes d
      join produits p on p.id = d.produit_id
      join vendeurs v on v.id = d.vendeur_id
      where ${duMarche} and d.cree_le >= ${depuis}
      group by p.nom order by demandes desc, p.nom limit 10
    `);

    const ruptures = await this.lignes(sql`
      select p.nom as produit,
             count(*) filter (where s.etat = 'fini')::int as fini,
             count(*) filter (where s.etat = 'peu')::int as peu,
             count(*) filter (where s.etat = 'j_en_ai')::int as "jEnAi"
      from stocks s
      join produits p on p.id = s.produit_id
      join vendeurs v on v.id = s.vendeur_id
      where ${duMarche} and v.reseau_actif and not v.suspendu
      group by p.nom
      having count(*) filter (where s.etat <> 'j_en_ai') > 0
      order by count(*) filter (where s.etat = 'fini') desc, count(*) filter (where s.etat = 'peu') desc, p.nom
      limit 10
    `);

    const parJour = await this.lignes(sql`
      select to_char(jour, 'YYYY-MM-DD') as jour, coalesce(n, 0)::int as demandes
      from generate_series(date_trunc('day', now() at time zone 'Africa/Lubumbashi') - make_interval(days => ${jours - 1}),
                           date_trunc('day', now() at time zone 'Africa/Lubumbashi'), interval '1 day') as jour
      left join (
        select date_trunc('day', d.cree_le at time zone 'Africa/Lubumbashi') as j, count(*) as n
        from demandes d join vendeurs v on v.id = d.vendeur_id
        where ${duMarche} and d.cree_le >= ${depuis}
        group by 1
      ) t on t.j = jour
      order by jour
    `);

    const c = chiffres as Record<string, number | null>;
    const part = (a: number | null, b: number | null) => (b ? Math.round(((a ?? 0) / b) * 100) : null);
    return {
      marcheId,
      jours,
      indicateurs: {
        ...c,
        // Section 13 : fiabilité des données et utilité du réseau, en pourcentage.
        partStocksAJour: part(c.stocksAJourAujourdhui, c.vendeursAvecStock),
        partDemandesSatisfaites: part(c.demandesSatisfaites, c.demandes),
      },
      produitsDemandes,
      ruptures,
      parJour,
    };
  }

  private async lignes(requete: SQL): Promise<Record<string, unknown>[]> {
    const resultat = (await this.db.execute(requete)) as unknown as { rows?: Record<string, unknown>[] };
    return resultat.rows ?? (resultat as unknown as Record<string, unknown>[]);
  }
}
