import { describe, expect, it } from 'vitest';
import { potARemettre } from './remise-pot.js';

const ORGA = 'orga';
const A = 'a';
const B = 'b';
const valide = (receveurId: string, montant: number) => ({ receveurId, montant, statut: 'valide' as const });

describe('potARemettre', () => {
  it('remet à la bénéficiaire ce que l’organisatrice a collecté', () => {
    const dus = potARemettre({
      beneficiaires: [A],
      organisatriceId: ORGA,
      paiements: [valide(ORGA, 5000), valide(ORGA, 5000), valide(A, 5000)],
    });
    expect(dus.get(A)).toBe(10_000); // 15 000 au total, 5 000 déjà reçus directement
  });

  it('ne compte pas les paiements non validés ni rejetés', () => {
    const dus = potARemettre({
      beneficiaires: [A],
      organisatriceId: ORGA,
      paiements: [valide(ORGA, 5000), { receveurId: ORGA, montant: 5000, statut: 'declare' }, { receveurId: ORGA, montant: 5000, statut: 'rejete' }],
    });
    expect(dus.get(A)).toBe(5000);
  });

  it('rien à remettre si tout a été payé directement', () => {
    expect(potARemettre({ beneficiaires: [A], organisatriceId: ORGA, paiements: [valide(A, 5000)] }).size).toBe(0);
  });

  it('l’organisatrice bénéficiaire garde son pot', () => {
    expect(potARemettre({ beneficiaires: [ORGA], organisatriceId: ORGA, paiements: [valide(ORGA, 5000)] }).size).toBe(0);
  });

  it('tour partagé : le pot est coupé en deux, l’organisatrice garde sa moitié', () => {
    const dus = potARemettre({
      beneficiaires: [ORGA, B],
      organisatriceId: ORGA,
      paiements: [valide(ORGA, 4000), valide(ORGA, 6000)],
    });
    expect(dus.has(ORGA)).toBe(false);
    expect(dus.get(B)).toBe(5000);
  });

  it('tour partagé entre deux autres : chacune reçoit la moitié', () => {
    const dus = potARemettre({ beneficiaires: [A, B], organisatriceId: ORGA, paiements: [valide(ORGA, 9000), valide(ORGA, 1000)] });
    expect(dus.get(A)).toBe(5000);
    expect(dus.get(B)).toBe(5000);
  });
});
