import type { FrequenceLikelemba } from '../db/schema.js';
import { jourDuTour } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';

/** Niveau affiché à côté du score : une couleur et un mot, lisibles sans savoir lire les chiffres. */
export type NiveauTontine = 'nouveau' | 'bronze' | 'argent' | 'or';

/** Historique d'un membre, toutes likelembas confondues : pour choisir avec qui cotiser. */
export interface Fiabilite {
  /** Cotisations notées. */
  cotisations: number;
  /** Dont notées après le jour du tour. */
  enRetard: number;
  /** Paiements déclarés puis refusés après litige. */
  rejetes: number;
  /** Score de tontine, de 0 à 100 : plus on cotise, et à l'heure, plus il monte. */
  score: number;
  niveau: NiveauTontine;
}

export interface CotisationDatee {
  tour: number;
  debut: string;
  frequence: FrequenceLikelemba;
  notee: Date;
}

/** Points de régularité : la part des cotisations à l'heure, comptée pleinement à partir de 10 cotisations. */
export const POINTS_REGULARITE = 60;
export const COTISATIONS_POUR_REGULARITE = 10;
/** Points de participation : une part par cotisation, le maximum à 30 cotisations. */
export const POINTS_PARTICIPATION = 40;
export const COTISATIONS_POUR_PARTICIPATION = 30;
/** Un paiement refusé après litige (fausse preuve, argent jamais reçu) coûte cher. */
export const PENALITE_REJET = 10;
/** En dessous, pas encore assez d'historique pour juger : « Nouveau ». */
export const COTISATIONS_MIN_NIVEAU = 3;

/**
 * Score de tontine (0 à 100). Celui qui participe beaucoup et cotise à l'heure monte ;
 * les retards et les paiements refusés le font baisser.
 */
export function scoreTontine(cotisations: number, enRetard: number, rejetes: number): number {
  if (cotisations === 0) return 0;
  const aLHeure = Math.max(0, cotisations - enRetard);
  const regularite =
    POINTS_REGULARITE * (aLHeure / cotisations) * Math.min(1, cotisations / COTISATIONS_POUR_REGULARITE);
  const participation =
    POINTS_PARTICIPATION * Math.min(1, cotisations / COTISATIONS_POUR_PARTICIPATION);
  const brut = regularite + participation - PENALITE_REJET * rejetes;
  return Math.max(0, Math.min(100, Math.round(brut)));
}

export function niveauTontine(cotisations: number, score: number): NiveauTontine {
  if (cotisations < COTISATIONS_MIN_NIVEAU) return 'nouveau';
  if (score >= 80) return 'or';
  if (score >= 50) return 'argent';
  return 'bronze';
}

export function fiabilite(
  cotisations: CotisationDatee[],
  rejetes: number,
): Fiabilite {
  const enRetard = cotisations.filter(
    (c) => jourLocal(c.notee) > jourDuTour(c.debut, c.frequence, c.tour),
  ).length;
  const score = scoreTontine(cotisations.length, enRetard, rejetes);
  return {
    cotisations: cotisations.length,
    enRetard,
    rejetes,
    score,
    niveau: niveauTontine(cotisations.length, score),
  };
}
