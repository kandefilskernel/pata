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
 * Amende de retard d'un membre : pour chaque tour déjà commencé où il doit cotiser (pas le sien),
 * chaque jour après le jour du tour coûte [parJour]. Payer le jour même du tour, c'est à l'heure.
 * Un tour pas encore payé compte jusqu'à aujourd'hui.
 */
export function amendeDeRetard(options: {
  debut: string;
  frequence: FrequenceLikelemba;
  /** Tour en cours (0 si pas commencé). */
  tourEnCours: number;
  /** Le tour où ce membre reçoit : il ne cotise pas ce tour-là. */
  sonTour: number;
  parJour: number;
  aujourdhui: string;
  cotisations: CotisationNotee[];
}): Amende {
  let jours = 0;
  for (let tour = 1; tour <= options.tourEnCours; tour++) {
    if (tour === options.sonTour) continue;
    const jourTour = jourDuTour(options.debut, options.frequence, tour);
    const payee = options.cotisations.find((c) => c.tour === tour);
    jours += Math.max(0, joursEntre(jourTour, payee ? payee.jour : options.aujourdhui));
  }
  return { jours, montant: jours * options.parJour };
}
