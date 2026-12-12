import type { Metier, Vendeur } from '../db/schema.js';

/** Les métiers qu'on trouve dans l'annuaire du réseau, à côté des vendeurs du marché. */
export const METIERS_SERVICES = ['commissionnaire', 'terrains', 'transporteur', 'artisan'] as const satisfies readonly Metier[];

/** Un vendeur travaille au marché ; les autres métiers donnent une ville et les quartiers où ils travaillent. */
export const auMarche = (metier: Metier): boolean => metier === 'vendeur';

const rempli = (texte: string | null) => Boolean(texte?.trim());

/**
 * Ce qu'il faut pour finir l'inscription, selon le métier :
 * - vendeur : nom, marché, ce qu'il vend, étal ou allée ;
 * - commissionnaire, terrains : nom, ville, quartiers couverts ;
 * - transporteur, artisan : nom, ville, moyen de transport ou spécialité, quartier ou zone.
 */
export function profilComplet(
  v: Pick<Vendeur, 'metier' | 'nom' | 'marcheId' | 'ville' | 'categoriePrincipale' | 'emplacement'>,
): boolean {
  if (!rempli(v.nom) || !rempli(v.emplacement)) return false;
  switch (v.metier) {
    case 'vendeur':
      return Boolean(v.marcheId) && rempli(v.categoriePrincipale);
    case 'commissionnaire':
    case 'terrains':
      return rempli(v.ville);
    case 'transporteur':
    case 'artisan':
      return rempli(v.ville) && rempli(v.categoriePrincipale);
  }
}
