import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NiveauAdmin, Vendeur } from '../db/schema.js';

/**
 * Ce qu'on peut faire dans l'administration.
 * - tableau : tableaux de bord agrégés (comité de marché : seulement le sien) ;
 * - voir : listes et fiches (vendeurs, demandes, photos, likelembas) ;
 * - moderer : suspendre un compte, retirer une photo ;
 * - gerer : marchés, catalogue, catégories, rôles et niveaux, journal ;
 * - effacer : supprimer toutes les données de Pata Leo (niveau « super » seulement).
 */
export type Permission = 'tableau' | 'voir' | 'moderer' | 'gerer' | 'effacer';

const PAR_NIVEAU: Record<NiveauAdmin, Permission[]> = {
  lecture: ['tableau', 'voir'],
  moderation: ['tableau', 'voir', 'moderer'],
  total: ['tableau', 'voir', 'moderer', 'gerer'],
  super: ['tableau', 'voir', 'moderer', 'gerer', 'effacer'],
};

/** Permissions d'un compte : l'équipe Pata selon son niveau (lecture si aucun), le comité ne voit que le tableau. */
export function permissionsDe(vendeur: Pick<Vendeur, 'role' | 'niveauAdmin'>): Permission[] {
  if (vendeur.role === 'admin') return PAR_NIVEAU[vendeur.niveauAdmin ?? 'lecture'];
  if (vendeur.role === 'comite') return ['tableau'];
  return [];
}

export function peut(vendeur: Pick<Vendeur, 'role' | 'niveauAdmin'>, permission: Permission): boolean {
  return permissionsDe(vendeur).includes(permission);
}

const CLE_PERMISSION = 'pata:permission';

/** Réserve une route d'administration à ceux qui ont cette permission. */
export const Exige = (permission: Permission) => SetMetadata(CLE_PERMISSION, permission);

/**
 * Placée sur les contrôleurs d'administration (@UseGuards), après la garde globale d'authentification.
 * Une route sans @Exige est refusée : on ne peut pas oublier de la protéger.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permission = this.reflector.getAllAndOverride<Permission | undefined>(CLE_PERMISSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    const vendeur = context.switchToHttp().getRequest<{ user?: Vendeur }>().user;
    if (!permission || !vendeur || !peut(vendeur, permission)) throw new ForbiddenException('Accès réservé');
    return true;
  }
}
