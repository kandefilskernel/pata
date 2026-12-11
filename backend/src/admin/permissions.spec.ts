import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Vendeur } from '../db/schema.js';
import { Exige, PermissionGuard, permissionsDe, type Permission } from './permissions.js';

describe('permissionsDe', () => {
  it('réserve l’effacement total au niveau super', () => {
    expect(permissionsDe({ role: 'admin', niveauAdmin: 'total' })).not.toContain('effacer');
    expect(permissionsDe({ role: 'admin', niveauAdmin: 'super' })).toContain('effacer');
  });

  it('donne à l’équipe Pata les permissions de son niveau', () => {
    expect(permissionsDe({ role: 'admin', niveauAdmin: 'lecture' })).toEqual(['tableau', 'voir']);
    expect(permissionsDe({ role: 'admin', niveauAdmin: 'moderation' })).toEqual(['tableau', 'voir', 'moderer']);
    expect(permissionsDe({ role: 'admin', niveauAdmin: 'total' })).toEqual(['tableau', 'voir', 'moderer', 'gerer']);
  });

  it('met un membre de l’équipe sans niveau en lecture seule', () => {
    expect(permissionsDe({ role: 'admin', niveauAdmin: null })).toEqual(['tableau', 'voir']);
  });

  it('limite le comité au tableau de bord, et ne donne rien aux vendeurs', () => {
    expect(permissionsDe({ role: 'comite', niveauAdmin: null })).toEqual(['tableau']);
    expect(permissionsDe({ role: 'vendeur', niveauAdmin: null })).toEqual([]);
    expect(permissionsDe({ role: 'grossiste', niveauAdmin: 'total' })).toEqual([]);
  });
});

describe('PermissionGuard', () => {
  const garde = new PermissionGuard(new Reflector());

  function contexte(permission: Permission | undefined, user: Partial<Vendeur> | undefined): ExecutionContext {
    class Controleur {}
    const route = () => undefined;
    if (permission) Exige(permission)(route);
    return {
      getHandler: () => route,
      getClass: () => Controleur,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext;
  }

  it('laisse passer celui qui a la permission', () => {
    expect(garde.canActivate(contexte('moderer', { role: 'admin', niveauAdmin: 'moderation' }))).toBe(true);
  });

  it('refuse celui qui ne l’a pas', () => {
    expect(() => garde.canActivate(contexte('gerer', { role: 'admin', niveauAdmin: 'moderation' }))).toThrow(ForbiddenException);
    expect(() => garde.canActivate(contexte('voir', { role: 'comite', niveauAdmin: null }))).toThrow(ForbiddenException);
  });

  it('refuse une route qui n’a pas dit ce qu’elle exige', () => {
    expect(() => garde.canActivate(contexte(undefined, { role: 'admin', niveauAdmin: 'total' }))).toThrow(ForbiddenException);
  });

  it('refuse sans compte connecté', () => {
    expect(() => garde.canActivate(contexte('tableau', undefined))).toThrow(ForbiddenException);
  });
});
