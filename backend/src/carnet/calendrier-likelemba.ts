import type { FrequenceLikelemba } from '../db/schema.js';

/** Le jour (AAAA-MM-JJ) du tour n (1 = premier tour), à partir du jour de début. */
export function jourDuTour(debut: string, frequence: FrequenceLikelemba, n: number): string {
  const [annee, mois, jour] = debut.split('-').map(Number);
  if (frequence === 'mois') {
    // Le 31 janvier + 1 mois = le 28 (ou 29) février : on reste dans le bon mois.
    const cible = new Date(Date.UTC(annee, mois - 1 + (n - 1), 1));
    const dernierJour = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
    cible.setUTCDate(Math.min(jour, dernierJour));
    return cible.toISOString().slice(0, 10);
  }
  const pas = frequence === 'jour' ? 1 : 7;
  return new Date(Date.UTC(annee, mois - 1, jour + (n - 1) * pas)).toISOString().slice(0, 10);
}

export interface Position {
  /** Tour en cours (1 à nombre de membres), 0 si la likelemba n'a pas commencé. */
  tour: number;
  /** Tous les tours sont passés. */
  terminee: boolean;
  /** Jour du tour en cours, ou du premier tour si elle n'a pas commencé. */
  jourTour: string;
  /** Jour du tour suivant, null après le dernier tour. */
  jourSuivant: string | null;
}

/** Où en est la likelemba aujourd'hui : un tour par membre, dans l'ordre. */
export function position(debut: string, frequence: FrequenceLikelemba, nombreMembres: number, aujourdhui: string): Position {
  if (aujourdhui < debut) return { tour: 0, terminee: false, jourTour: debut, jourSuivant: debut };
  let tour = 1;
  while (tour < nombreMembres && jourDuTour(debut, frequence, tour + 1) <= aujourdhui) tour++;
  const apresDernier = jourDuTour(debut, frequence, nombreMembres + 1);
  return {
    tour,
    terminee: aujourdhui >= apresDernier,
    jourTour: jourDuTour(debut, frequence, tour),
    jourSuivant: tour < nombreMembres ? jourDuTour(debut, frequence, tour + 1) : null,
  };
}
