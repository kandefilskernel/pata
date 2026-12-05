import type { FrequenceLikelemba } from '../db/schema.js';
import { jourDuTour } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';

/** Historique d'un membre, toutes likelembas confondues : pour choisir avec qui cotiser. */
export interface Fiabilite {
  /** Cotisations notées. */
  cotisations: number;
  /** Dont notées après le jour du tour. */
  enRetard: number;
  /** Paiements déclarés puis refusés après litige. */
  rejetes: number;
}

export interface CotisationDatee {
  tour: number;
  debut: string;
  frequence: FrequenceLikelemba;
  notee: Date;
}

export function fiabilite(
  cotisations: CotisationDatee[],
  rejetes: number,
): Fiabilite {
  const enRetard = cotisations.filter(
    (c) => jourLocal(c.notee) > jourDuTour(c.debut, c.frequence, c.tour),
  ).length;
  return { cotisations: cotisations.length, enRetard, rejetes };
}
