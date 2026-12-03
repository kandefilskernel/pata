import { estOuvert } from './heures.js';

// 08:00 UTC = 10:00 à Lubumbashi
const dixHeures = new Date('2026-12-02T08:00:00Z');
// 20:00 UTC = 22:00 à Lubumbashi
const vingtDeuxHeures = new Date('2026-12-02T20:00:00Z');

describe('estOuvert', () => {
  it('ouvert pendant la journée', () => {
    expect(estOuvert('07:00-18:00', dixHeures)).toBe(true);
  });

  it('fermé le soir', () => {
    expect(estOuvert('07:00-18:00', vingtDeuxHeures)).toBe(false);
  });

  it('gère une plage qui passe minuit', () => {
    expect(estOuvert('18:00-02:00', vingtDeuxHeures)).toBe(true);
    expect(estOuvert('18:00-02:00', dixHeures)).toBe(false);
  });

  it('null quand les heures ne sont pas renseignées ou mal écrites', () => {
    expect(estOuvert(null, dixHeures)).toBeNull();
    expect(estOuvert('le matin', dixHeures)).toBeNull();
  });
});
