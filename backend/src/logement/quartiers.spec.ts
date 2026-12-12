import { describe, expect, it } from 'vitest';
import { couvreQuartier } from './quartiers.js';

describe('couvreQuartier', () => {
  it('un quartier de la liste du commissionnaire', () => {
    expect(couvreQuartier('Matete, Lemba, Ngaba', 'Matete')).toBe(true);
    expect(couvreQuartier('Matete, Lemba, Ngaba', 'ngaba')).toBe(true);
  });

  it('ignore les accents et les majuscules', () => {
    expect(couvreQuartier('Limete, Bandalungwa', 'LIMETÉ')).toBe(true);
  });

  it('le quartier de la demande peut être plus précis', () => {
    expect(couvreQuartier('Matete', 'Matete, quartier Mbomu')).toBe(true);
    expect(couvreQuartier('Matete', 'Matete Mbomu')).toBe(true);
  });

  it('un autre quartier n’est pas couvert', () => {
    expect(couvreQuartier('Matete, Lemba', 'Kimbanseke')).toBe(false);
    expect(couvreQuartier(null, 'Matete')).toBe(false);
    expect(couvreQuartier('Matete', '')).toBe(false);
  });
});
