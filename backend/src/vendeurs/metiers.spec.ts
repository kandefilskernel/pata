import { describe, expect, it } from 'vitest';
import { profilComplet } from './metiers.js';

const vide = { nom: null, marcheId: null, ville: null, categoriePrincipale: null, emplacement: null };

describe('profilComplet', () => {
  it('vendeur : nom, marché, ce qu’il vend et étal', () => {
    const v = { ...vide, metier: 'vendeur' as const, nom: 'Mama Julie', categoriePrincipale: 'Légumes', emplacement: 'Allée B' };
    expect(profilComplet(v)).toBe(false); // sans marché
    expect(profilComplet({ ...v, marcheId: 'm1' })).toBe(true);
  });

  it('commissionnaire : nom, ville et quartiers, sans marché', () => {
    const c = { ...vide, metier: 'commissionnaire' as const, nom: 'Papa Jean', emplacement: 'Matete, Lemba' };
    expect(profilComplet(c)).toBe(false); // sans ville
    expect(profilComplet({ ...c, ville: 'Kinshasa' })).toBe(true);
    expect(profilComplet({ ...c, ville: 'Kinshasa', emplacement: '  ' })).toBe(false);
  });

  it('transporteur et artisan : aussi le moyen de transport ou la spécialité', () => {
    const t = { ...vide, metier: 'transporteur' as const, nom: 'Djo', ville: 'Kinshasa', emplacement: 'Rond-point Ngaba' };
    expect(profilComplet(t)).toBe(false);
    expect(profilComplet({ ...t, categoriePrincipale: 'Taxi-moto' })).toBe(true);
    expect(profilComplet({ ...t, metier: 'artisan', categoriePrincipale: 'Couturier' })).toBe(true);
  });
});
