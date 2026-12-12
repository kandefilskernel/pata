import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { normaliser, verifierPeutPublier } from './biens.regles.js';

describe('verifierPeutPublier', () => {
  it('le commissionnaire publie des locations, pas des ventes', () => {
    expect(() => verifierPeutPublier('commissionnaire', 'location')).not.toThrow();
    expect(() => verifierPeutPublier('commissionnaire', 'vente_terrain')).toThrow(ForbiddenException);
  });

  it('le vendeur de terrains publie des maisons et des terrains à vendre', () => {
    expect(() => verifierPeutPublier('terrains', 'vente_maison')).not.toThrow();
    expect(() => verifierPeutPublier('terrains', 'vente_terrain')).not.toThrow();
    expect(() => verifierPeutPublier('terrains', 'location')).toThrow(ForbiddenException);
  });

  it('les autres métiers ne publient pas', () => {
    expect(() => verifierPeutPublier('vendeur', 'location')).toThrow(ForbiddenException);
    expect(() => verifierPeutPublier('transporteur', 'vente_maison')).toThrow(ForbiddenException);
  });
});

describe('normaliser', () => {
  it('pas de chambres pour un terrain, pas de garantie pour une vente', () => {
    expect(normaliser('vente_terrain', { chambres: 3, garantieMois: 2 })).toEqual({ chambres: null, garantieMois: null });
    expect(normaliser('vente_maison', { chambres: 3, garantieMois: 2 })).toEqual({ chambres: 3, garantieMois: null });
    expect(normaliser('location', { chambres: 2, garantieMois: 3 })).toEqual({ chambres: 2, garantieMois: 3 });
  });

  it('ne touche pas aux champs absents', () => {
    expect(normaliser('vente_terrain', {})).toEqual({});
  });

  it('« loué » pour une location, « vendu » pour une vente', () => {
    expect(normaliser('location', { statut: 'loue' })).toEqual({ statut: 'loue' });
    expect(() => normaliser('location', { statut: 'vendu' })).toThrow(BadRequestException);
    expect(() => normaliser('vente_maison', { statut: 'loue' })).toThrow(BadRequestException);
  });
});
