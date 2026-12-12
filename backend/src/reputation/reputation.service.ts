import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, avg, count, eq, inArray, isNotNull, sql, sum } from 'drizzle-orm';
import { FUSEAU, jourLocal } from '../carnet/etat-credit.js';
import type { Env } from '../config/env.js';
import type { Database } from '../db/database.js';
import { notes, recommandations } from '../db/schema.js';
import type { Reputation } from '../vendeurs/vendeurs.dto.js';

/** Notes, badge « Vendeur fiable » et compteurs de dépannages (section 5.2). */
@Injectable()
export class ReputationService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Badge « Vendeur fiable » : seuils réglables, car le cahier des charges ne les fixe pas. */
  estFiable(moyenne: number | null, nombre: number): boolean {
    return (
      moyenne !== null &&
      nombre >= this.config.get('BADGE_NOTES_MIN', { infer: true }) &&
      moyenne >= this.config.get('BADGE_NOTE_MIN', { infer: true })
    );
  }

  /** Réputation de plusieurs vendeurs en une seule requête. */
  async de(ids: string[]): Promise<Map<string, Reputation>> {
    const resultat = new Map<string, Reputation>();
    if (ids.length === 0) return resultat;
    const lignes = await this.db
      .select({ cibleId: notes.cibleId, moyenne: avg(notes.valeur), nombre: count() })
      .from(notes)
      .where(inArray(notes.cibleId, [...new Set(ids)]))
      .groupBy(notes.cibleId);
    for (const l of lignes) {
      const moyenne = l.moyenne === null ? null : Math.round(Number(l.moyenne) * 10) / 10;
      resultat.set(l.cibleId, { moyenne, nombreNotes: l.nombre, vendeurFiable: this.estFiable(moyenne, l.nombre) });
    }
    return resultat;
  }

  /** Dépannages donnés (confirmés) par chaque vendeur : « il aide les autres ». */
  async depannagesDonnes(ids: string[]): Promise<Map<string, number>> {
    const resultat = new Map<string, number>();
    if (ids.length === 0) return resultat;
    const lignes = await this.db
      .select({ id: recommandations.vendeurSourceId, nombre: count() })
      .from(recommandations)
      .where(and(eq(recommandations.confirmee, true), inArray(recommandations.vendeurSourceId, ids)))
      .groupBy(recommandations.vendeurSourceId);
    for (const l of lignes) resultat.set(l.id, l.nombre);
    return resultat;
  }

  /** L'écran « Mon réseau » : badge, dépannages donnés et reçus, primes à recevoir. */
  async statistiques(vendeurId: string) {
    const reputation = (await this.de([vendeurId])).get(vendeurId) ?? {
      moyenne: null,
      nombreNotes: 0,
      vendeurFiable: false,
    };
    const [compteurs] = await this.db
      .select({
        // Dépannage donné : j'ai envoyé mon client chez un collègue (section 6 : la prime et
        // le point de confiance vont à celui qui recommande). Reçu : un collègue m'a envoyé le sien.
        donnes: sql<number>`count(*) filter (where ${recommandations.vendeurSourceId} = ${vendeurId})`.mapWith(Number),
        recus: sql<number>`count(*) filter (where ${recommandations.vendeurDestinationId} = ${vendeurId})`.mapWith(Number),
      })
      .from(recommandations)
      .where(
        and(
          eq(recommandations.confirmee, true),
          sql`(${recommandations.vendeurSourceId} = ${vendeurId} or ${recommandations.vendeurDestinationId} = ${vendeurId})`,
        ),
      );
    const [primes] = await this.db
      .select({ total: sum(recommandations.prime) })
      .from(recommandations)
      .where(
        and(
          eq(recommandations.vendeurSourceId, vendeurId),
          eq(recommandations.confirmee, true),
          eq(recommandations.primeRecue, false),
          isNotNull(recommandations.prime),
        ),
      );
    // Maquette, accueil : « 3 clients redirigés aujourd'hui ». Ce que la vendeuse a fait dans la
    // journée (heure de Lubumbashi), confirmé ou pas encore par le collègue.
    const [jour] = await this.db
      .select({ nombre: count() })
      .from(recommandations)
      .where(
        and(
          eq(recommandations.vendeurSourceId, vendeurId),
          sql`${recommandations.creeLe} >= (${jourLocal()}::date::timestamp at time zone ${FUSEAU})`,
        ),
      );
    return {
      ...reputation,
      clientsRedirigesAujourdhui: jour?.nombre ?? 0,
      depannagesDonnes: compteurs?.donnes ?? 0,
      depannagesRecus: compteurs?.recus ?? 0,
      primesARecevoir: Number(primes?.total ?? 0),
    };
  }

  /** Section 9.4 : un vendeur qui reçoit de mauvaises notes répétées est examiné par l'équipe. */
  async mauvaisesNotes(vendeurId: string): Promise<number> {
    const [ligne] = await this.db
      .select({ nombre: count() })
      .from(notes)
      .where(and(eq(notes.cibleId, vendeurId), sql`${notes.valeur} <= 2`));
    return ligne?.nombre ?? 0;
  }
}
