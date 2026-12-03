import { z } from 'zod';
import type { Vendeur } from '../db/schema.js';
import { estOuvert, FORMAT_HEURES } from './heures.js';

const texteCourt = (max: number) => z.string().trim().min(1).max(max);

export const modifierProfilSchema = z
  .object({
    nom: texteCourt(80),
    marcheId: z.uuid(),
    categoriePrincipale: texteCourt(60),
    emplacement: texteCourt(80),
    langue: z.enum(['fr', 'sw', 'ln']),
    reseauActif: z.boolean(),
    heuresOuverture: z.string().regex(FORMAT_HEURES, 'Format attendu : 07:00-18:00').nullable(),
  })
  .partial();
export type ModifierProfil = z.infer<typeof modifierProfilSchema>;

export const jetonPushSchema = z.object({ jeton: z.string().min(10).max(4096).nullable() });
export type JetonPush = z.infer<typeof jetonPushSchema>;

/** Le profil du vendeur connecté. */
export function profilDto(v: Vendeur) {
  return {
    id: v.id,
    telephone: v.telephone,
    nom: v.nom,
    marcheId: v.marcheId,
    categoriePrincipale: v.categoriePrincipale,
    emplacement: v.emplacement,
    photoEtal: v.photoEtal,
    langue: v.langue,
    reseauActif: v.reseauActif,
    heuresOuverture: v.heuresOuverture,
    role: v.role,
    profilComplet: Boolean(v.nom && v.marcheId && v.categoriePrincipale && v.emplacement),
  };
}

export interface Reputation {
  moyenne: number | null;
  nombreNotes: number;
  vendeurFiable: boolean;
}

/** Ce qu'un collègue du réseau voit d'un vendeur : de quoi le trouver, le joindre et lui faire confiance. */
export function collegueDto(v: Vendeur, reputation?: Reputation) {
  return {
    id: v.id,
    nom: v.nom,
    telephone: v.telephone,
    categoriePrincipale: v.categoriePrincipale,
    emplacement: v.emplacement,
    photoEtal: v.photoEtal,
    heuresOuverture: v.heuresOuverture,
    ouvert: estOuvert(v.heuresOuverture), // false : ne pas l'appeler maintenant
    moyenne: reputation?.moyenne ?? null,
    nombreNotes: reputation?.nombreNotes ?? 0,
    vendeurFiable: reputation?.vendeurFiable ?? false,
  };
}
