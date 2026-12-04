import { describe, expect, it, vi } from 'vitest';
import type { AuthenticationRegistry } from '@nestjs/authentication';
import type { Vendeur } from '../db/schema.js';
import { VendeursRepository } from '../vendeurs/vendeurs.repository.js';
import { JwtAuth } from './jwt-auth.provider.js';

/** Un vendeur minimal pour les tests : seules comptent ici la version du jeton et la suspension. */
function vendeur(partiel: Partial<Vendeur>): Vendeur {
  return { id: 'v1', suspendu: false, jetonVersion: 1, ...partiel } as Vendeur;
}

function provider(trouve: Vendeur | null) {
  const vendeurs = { trouverParId: vi.fn().mockResolvedValue(trouve) } as unknown as VendeursRepository;
  const registry = { registerProvider: vi.fn() } as unknown as AuthenticationRegistry;
  const auth = new JwtAuth(vendeurs, registry);
  // validate est protégée : on l'appelle directement pour ce test.
  return (claims: Record<string, unknown>) => (auth as unknown as { validate(c: unknown): Promise<Vendeur | null> }).validate(claims);
}

describe('JwtAuth.validate', () => {
  it('accepte un jeton dont la version correspond au compte', async () => {
    const valider = provider(vendeur({ jetonVersion: 3 }));
    expect(await valider({ sub: 'v1', ver: 3 })).not.toBeNull();
  });

  it('refuse un jeton dont la version est périmée (déconnexion de tous les appareils)', async () => {
    const valider = provider(vendeur({ jetonVersion: 4 }));
    expect(await valider({ sub: 'v1', ver: 3 })).toBeNull();
  });

  it('accepte un ancien jeton sans version tant que le compte est en version 1 (pas de déconnexion au déploiement)', async () => {
    const valider = provider(vendeur({ jetonVersion: 1 }));
    expect(await valider({ sub: 'v1' })).not.toBeNull();
  });

  it('refuse un ancien jeton sans version après une déconnexion de tous les appareils', async () => {
    const valider = provider(vendeur({ jetonVersion: 2 }));
    expect(await valider({ sub: 'v1' })).toBeNull();
  });

  it('refuse un compte suspendu même si la version correspond', async () => {
    const valider = provider(vendeur({ jetonVersion: 1, suspendu: true }));
    expect(await valider({ sub: 'v1', ver: 1 })).toBeNull();
  });

  it('refuse un jeton sans sujet ou dont le compte est introuvable', async () => {
    expect(await provider(null)({ sub: 'inconnu', ver: 1 })).toBeNull();
    expect(await provider(vendeur({}))({ ver: 1 })).toBeNull();
  });
});
