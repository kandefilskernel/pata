import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role, Vendeur } from '../db/schema.js';

const CLE_ROLES = 'pata:roles';

/** Réserve une route à certains rôles (équipe Pata, comité de marché, grossiste). */
export const Roles = (...roles: Role[]) => SetMetadata(CLE_ROLES, roles);

/**
 * Vérifie le rôle du vendeur connecté. Placée sur les routes (@UseGuards), elle s'exécute
 * après la garde globale d'authentification : le vendeur est déjà chargé depuis la base.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(CLE_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;
    const vendeur = context.switchToHttp().getRequest<{ user?: Vendeur }>().user;
    if (!vendeur || !roles.includes(vendeur.role)) throw new ForbiddenException('Accès réservé');
    return true;
  }
}
