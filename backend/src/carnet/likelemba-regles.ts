import { randomInt } from 'node:crypto';
import type { FrequenceLikelemba } from '../db/schema.js';
import { jourDuTour } from './calendrier-likelemba.js';

/**
 * Ordre des tours tiré au sort par le serveur (Fisher-Yates avec le hasard cryptographique) :
 * personne, pas même l'organisatrice, ne peut choisir qui reçoit en premier.
 */
export function tirerOrdre<T>(membres: readonly T[]): T[] {
  const ordre = [...membres];
  for (let i = ordre.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [ordre[i], ordre[j]] = [ordre[j], ordre[i]];
  }
  return ordre;
}

/** Nombre de jours entre deux jours AAAA-MM-JJ (b - a). */
function joursEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export interface CotisationNotee {
  tour: number;
  /** Jour (heure de Lubumbashi) où la cotisation a été notée. */
  jour: string;
}

export interface Amende {
  /** Jours de retard cumulés sur tous les tours. */
  jours: number;
  montant: number;
}

/**
 * Amende de retard d'un membre : pour chaque tour déjà commencé où il doit cotiser (pas les siens),
 * chaque jour après le jour du tour coûte [parJour]. Payer le jour même du tour, c'est à l'heure.
 * Un tour pas encore payé compte jusqu'à aujourd'hui.
 */
export function amendeDeRetard(options: {
  debut: string;
  frequence: FrequenceLikelemba;
  /** Tour en cours (0 si pas commencé). */
  tourEnCours: number;
  /** Les tours où ce membre reçoit (deux avec deux parts) : il ne cotise pas ces tours-là. */
  sesTours: readonly number[];
  parJour: number;
  aujourdhui: string;
  cotisations: CotisationNotee[];
}): Amende {
  let jours = 0;
  for (let tour = 1; tour <= options.tourEnCours; tour++) {
    if (options.sesTours.includes(tour)) continue;
    const jourTour = jourDuTour(options.debut, options.frequence, tour);
    const payee = options.cotisations.find((c) => c.tour === tour);
    jours += Math.max(0, joursEntre(jourTour, payee ? payee.jour : options.aujourdhui));
  }
  return { jours, montant: jours * options.parJour };
}

/**
 * Parts de chaque membre, en demi-parts, d'après la liste des tours (qui reçoit à chaque tour) :
 * seul à un tour = une part (2), seul à deux tours = deux parts (4), à deux sur un tour = demi-part (1).
 * Lève une erreur (message pour la vendeuse) si la liste ne respecte pas ces règles.
 */
export function partsDesTours(tours: readonly (readonly string[])[]): Map<string, number> {
  const seul = new Map<string, number>();
  const demi = new Map<string, number>();
  for (const tour of tours) {
    if (tour.length < 1 || tour.length > 2) throw new Error('Un tour a une ou deux personnes');
    if (tour.length === 2 && tour[0] === tour[1]) throw new Error('Un tour partagé a deux personnes différentes');
    const compte = tour.length === 1 ? seul : demi;
    for (const id of tour) compte.set(id, (compte.get(id) ?? 0) + 1);
  }
  const parts = new Map<string, number>();
  for (const [id, n] of seul) {
    if (demi.has(id)) throw new Error('Une demi-part ne peut pas avoir aussi un tour entier');
    if (n > 2) throw new Error('Deux parts au plus par personne');
    parts.set(id, n * 2);
  }
  for (const [id, n] of demi) {
    if (n > 1) throw new Error('Une demi-part a un seul tour');
    parts.set(id, 1);
  }
  return parts;
}

/** Ce que cotise un membre à chaque tour où il ne reçoit pas : la cotisation du groupe × ses parts. */
export function cotisationDe(montant: number, demiParts: number): number {
  return (montant * demiParts) / 2;
}

/**
 * Où en est un membre vers son pot : cotisations faites sur celles à faire (on ne cotise pas
 * aux tours où l'on reçoit), le pot qu'il touchera en tout et son prochain tour à recevoir.
 * `jetons` : l'état de chaque tour, pour le carnet à cases. `tourEnCours` dépasse le nombre de tours quand c'est fini.
 * `cagnotte` est ce que touche un tour entier ; une demi-part en reçoit la moitié.
 */
export function progressionObjectif(p: {
  nombreTours: number;
  sesTours: readonly number[];
  toursCotises: readonly number[];
  /** Mes tours dont le pot m'a été remis et que j'ai confirmé reçu. */
  toursRecus: readonly number[];
  demiParts: number;
  cagnotte: number;
  tourEnCours: number;
}): {
  faites: number;
  total: number;
  pot: number;
  prochainTour: number | null;
  recus: number;
  jetons: ('pot_recu' | 'pot' | 'paye' | 'retard' | 'avenir')[];
} {
  const total = p.nombreTours - p.sesTours.length;
  const faites = new Set(p.toursCotises.filter((t) => !p.sesTours.includes(t))).size;
  const parTour = p.demiParts === 1 ? p.cagnotte / 2 : p.cagnotte;
  return {
    faites,
    total,
    pot: parTour * p.sesTours.length,
    prochainTour: p.sesTours.find((t) => t >= p.tourEnCours) ?? null,
    recus: p.sesTours.filter((t) => p.toursRecus.includes(t)).length,
    // Un jeton par tour, comme les cases cochées d'un carnet : le pot à recevoir, payé, en retard, à venir.
    jetons: Array.from({ length: p.nombreTours }, (_, i) => i + 1).map((t) =>
      p.sesTours.includes(t) ? (p.toursRecus.includes(t) ? 'pot_recu' : 'pot') : p.toursCotises.includes(t) ? 'paye' : t < p.tourEnCours ? 'retard' : 'avenir',
    ),
  };
}

/** Qui reçoit à chaque tour, lu dans tours_likelemba. */
export class Tours {
  private readonly parTour = new Map<number, string[]>();

  constructor(lignes: readonly { tour: number; vendeurId: string }[]) {
    for (const l of [...lignes].sort((a, b) => a.tour - b.tour)) {
      this.parTour.set(l.tour, [...(this.parTour.get(l.tour) ?? []), l.vendeurId]);
    }
  }

  /** Nombre de tours de la likelemba (= le total des parts). */
  get nombre(): number {
    return this.parTour.size;
  }

  /** Qui reçoit à ce tour (deux personnes pour un tour partagé à demi-part). */
  qui(tour: number): string[] {
    return this.parTour.get(tour) ?? [];
  }

  /** Les tours où ce membre reçoit, dans l'ordre. */
  de(vendeurId: string): number[] {
    return [...this.parTour].filter(([, ids]) => ids.includes(vendeurId)).map(([tour]) => tour);
  }
}
