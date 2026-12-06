import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Vendeur } from '../db/schema.js';
import { appliquerModification } from './admin-vendeurs.controller.js';

type Compte = Pick<Vendeur, 'id' | 'role' | 'niveauAdmin'>;
const total: Compte = { id: 'a', role: 'admin', niveauAdmin: 'total' };
const moderateur: Compte = { id: 'm', role: 'admin', niveauAdmin: 'moderation' };
const vendeuse: Compte = { id: 'v', role: 'vendeur', niveauAdmin: null };
const collegue: Compte = { id: 'c', role: 'admin', niveauAdmin: 'lecture' };

describe('appliquerModification', () => {
  it('laisse un modérateur suspendre une vendeuse', () => {
    expect(appliquerModification(moderateur, vendeuse, { suspendu: true })).toEqual({ suspendu: true });
  });

  it('réserve les rôles et la suspension de l’équipe au niveau total', () => {
    expect(() => appliquerModification(moderateur, vendeuse, { role: 'grossiste' })).toThrow(ForbiddenException);
    expect(() => appliquerModification(moderateur, collegue, { suspendu: true })).toThrow(ForbiddenException);
    expect(appliquerModification(total, collegue, { suspendu: true })).toEqual({ suspendu: true });
  });

  it('interdit de se suspendre ou de changer son propre rôle', () => {
    expect(() => appliquerModification(total, total, { suspendu: true })).toThrow(BadRequestException);
    expect(() => appliquerModification(total, total, { niveauAdmin: 'lecture' })).toThrow(BadRequestException);
  });

  it('nomme dans l’équipe en lecture seule par défaut, ou au niveau choisi', () => {
    expect(appliquerModification(total, vendeuse, { role: 'admin' })).toEqual({ role: 'admin', niveauAdmin: 'lecture' });
    expect(appliquerModification(total, vendeuse, { role: 'admin', niveauAdmin: 'moderation' })).toEqual({
      role: 'admin',
      niveauAdmin: 'moderation',
    });
    expect(appliquerModification(total, collegue, { niveauAdmin: 'total' })).toEqual({ role: 'admin', niveauAdmin: 'total' });
  });

  it('retire le niveau quand on quitte l’équipe, et le refuse hors de l’équipe', () => {
    expect(appliquerModification(total, collegue, { role: 'comite' })).toEqual({ role: 'comite', niveauAdmin: null });
    expect(() => appliquerModification(total, vendeuse, { niveauAdmin: 'total' })).toThrow(BadRequestException);
  });
});
