import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Bien, Metier, TypeBien } from '../db/schema.js';

/** Le commissionnaire publie des maisons à louer ; le vendeur de terrains, des maisons et des terrains à vendre. */
export const TYPES_PAR_METIER: Partial<Record<Metier, readonly TypeBien[]>> = {
  commissionnaire: ['location'],
  terrains: ['vente_maison', 'vente_terrain'],
};

export function verifierPeutPublier(metier: Metier, type: TypeBien): void {
  const permis = TYPES_PAR_METIER[metier];
  if (!permis) throw new ForbiddenException('Seuls les commissionnaires et les vendeurs de terrains publient des biens');
  if (!permis.includes(type)) {
    throw new ForbiddenException(
      metier === 'commissionnaire' ? 'Un commissionnaire publie des maisons à louer' : 'Vous publiez des maisons ou des terrains à vendre',
    );
  }
}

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
