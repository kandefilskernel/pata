import { BadRequestException } from '@nestjs/common';
import type { Bien, TypeBien } from '../db/schema.js';

// Tout le monde peut publier une maison ou un terrain (location ou vente), quel que soit son métier :
// un propriétaire, un commissionnaire, un vendeur de terrains ou un simple vendeur du marché.

export interface ChampsBien {
  chambres?: number | null;
  garantieMois?: number | null;
  statut?: Bien['statut'];
}

/**
 * Garde ce qui a un sens pour le type : pas de chambres pour un terrain, la garantie seulement pour une
 * location ; « loué » pour une location, « vendu » pour une vente.
 */
export function normaliser<T extends ChampsBien>(type: TypeBien, champs: T): T {
  const resultat = { ...champs };
  if (type === 'vente_terrain' && resultat.chambres !== undefined) resultat.chambres = null;
  if (type !== 'location' && resultat.garantieMois !== undefined) resultat.garantieMois = null;
  if (resultat.statut === 'loue' && type !== 'location') throw new BadRequestException('Un bien à vendre se marque « vendu »');
  if (resultat.statut === 'vendu' && type === 'location') throw new BadRequestException('Une location se marque « loué »');
  return resultat;
}
