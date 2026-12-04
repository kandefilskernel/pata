import { describe, expect, it } from 'vitest';
import { jourDuTour, position } from './calendrier-likelemba.js';

describe('jourDuTour', () => {
  it('avance d’un jour, d’une semaine ou d’un mois par tour', () => {
    expect(jourDuTour('2026-12-04', 'jour', 3)).toBe('2026-12-06');
    expect(jourDuTour('2026-12-04', 'semaine', 2)).toBe('2026-12-11');
    expect(jourDuTour('2026-12-28', 'semaine', 2)).toBe('2027-01-04');
    expect(jourDuTour('2026-12-04', 'mois', 2)).toBe('2027-01-04');
  });

  it('garde la fin du mois quand le mois suivant est plus court', () => {
    expect(jourDuTour('2027-01-31', 'mois', 2)).toBe('2027-02-28');
    expect(jourDuTour('2027-01-31', 'mois', 3)).toBe('2027-03-31');
  });
});

describe('position', () => {
  const debut = '2026-12-04';

  it('n’a pas commencé avant le premier jour', () => {
    expect(position(debut, 'semaine', 4, '2026-12-01')).toMatchObject({ tour: 0, terminee: false });
  });

  it('suit les tours, un par membre', () => {
    expect(position(debut, 'semaine', 4, '2026-12-04')).toMatchObject({ tour: 1, jourSuivant: '2026-12-11' });
    expect(position(debut, 'semaine', 4, '2026-12-17')).toMatchObject({ tour: 2, jourTour: '2026-12-11' });
    expect(position(debut, 'semaine', 4, '2026-12-25')).toMatchObject({ tour: 4, jourSuivant: null, terminee: false });
  });

  it('est terminée une période après le dernier tour', () => {
    expect(position(debut, 'semaine', 4, '2027-01-01')).toMatchObject({ tour: 4, terminee: true });
  });
});
