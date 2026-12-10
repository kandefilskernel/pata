import { describe, expect, it } from 'vitest';
import {
  codeConcorde,
  codeEspeces,
  fenetre,
  FENETRE_SECONDES,
} from './code-especes.js';
import { fiabilite, niveauTontine, scoreTontine } from './fiabilite.js';

const CLE = '0123456789abcdef0123456789abcdef';
const LK = '11111111-1111-4111-8111-111111111111';
const PAYEUR = '22222222-2222-4222-8222-222222222222';

describe('codeEspeces', () => {
  it('donne 4 ou 8 chiffres, stables', () => {
    const f = fenetre(new Date('2026-12-05T10:00:00Z'));
    const pin = codeEspeces(CLE, LK, 2, PAYEUR, f, 4);
    expect(pin).toMatch(/^\d{4}$/);
    expect(codeEspeces(CLE, LK, 2, PAYEUR, f, 4)).toBe(pin);
    expect(codeEspeces(CLE, LK, 2, PAYEUR, f, 8)).toMatch(/^\d{8}$/);
  });

  it('valeur connue (doit être la même que le calcul du téléphone)', () => {
    expect(codeEspeces(CLE, LK, 2, PAYEUR, 2_941_000, 8)).toBe('53379859');
    expect(codeEspeces(CLE, LK, 2, PAYEUR, 2_941_000, 4)).toBe('9859');
  });

  it('change avec le cotisant, le tour et la fenêtre', () => {
    const f = 2_941_000;
    const base = codeEspeces(CLE, LK, 2, PAYEUR, f, 8);
    expect(codeEspeces(CLE, LK, 3, PAYEUR, f, 8)).not.toBe(base);
    expect(codeEspeces(CLE, LK, 2, LK, f, 8)).not.toBe(base);
    expect(codeEspeces(CLE, LK, 2, PAYEUR, f + 1, 8)).not.toBe(base);
  });
});

describe('codeConcorde', () => {
  const declare = new Date('2026-12-05T10:00:00Z');
  it('accepte un code calculé jusqu’à une heure avant ou après', () => {
    const plusTard = new Date(declare.getTime() + 50 * 60_000);
    const pin = codeEspeces(CLE, LK, 1, PAYEUR, fenetre(plusTard), 4);
    expect(codeConcorde(pin, CLE, LK, 1, PAYEUR, declare)).toBe(true);
  });
  it('refuse un code trop vieux, faux ou mal formé', () => {
    const vieux = new Date(declare.getTime() - 3 * 3600_000);
    expect(
      codeConcorde(
        codeEspeces(CLE, LK, 1, PAYEUR, fenetre(vieux), 4),
        CLE,
        LK,
        1,
        PAYEUR,
        declare,
      ),
    ).toBe(false);
    expect(codeConcorde('12a4', CLE, LK, 1, PAYEUR, declare)).toBe(false);
    expect(codeConcorde('123', CLE, LK, 1, PAYEUR, declare)).toBe(false);
  });
  it('fenêtre de 10 minutes', () => expect(FENETRE_SECONDES).toBe(600));
});

describe('fiabilite', () => {
  it('compte les cotisations notées après le jour du tour', () => {
    const f = fiabilite(
      [
        {
          tour: 1,
          debut: '2026-12-01',
          frequence: 'semaine',
          notee: new Date('2026-12-01T09:00:00Z'),
        },
        {
          tour: 2,
          debut: '2026-12-01',
          frequence: 'semaine',
          notee: new Date('2026-12-10T09:00:00Z'),
        },
      ],
      1,
    );
    expect(f).toEqual({ cotisations: 2, enRetard: 1, rejetes: 1, score: 0, niveau: 'nouveau' });
  });
});

describe('scoreTontine', () => {
  it('vaut 0 sans cotisation', () => expect(scoreTontine(0, 0, 0)).toBe(0));
  it("une seule cotisation à l'heure ne suffit pas pour un bon score", () =>
    expect(scoreTontine(1, 0, 0)).toBe(7));
  it("plus on participe à l'heure, plus le score monte", () => {
    expect(scoreTontine(10, 0, 0)).toBe(73);
    expect(scoreTontine(20, 0, 0)).toBe(87);
    expect(scoreTontine(30, 0, 0)).toBe(100);
    expect(scoreTontine(60, 0, 0)).toBe(100);
  });
  it('les retards font baisser la régularité', () => {
    expect(scoreTontine(30, 3, 0)).toBe(94);
    expect(scoreTontine(30, 30, 0)).toBe(40);
  });
  it('chaque paiement refusé coûte 10 points, sans descendre sous 0', () => {
    expect(scoreTontine(30, 0, 2)).toBe(80);
    expect(scoreTontine(2, 0, 5)).toBe(0);
  });
});

describe('niveauTontine', () => {
  it("« nouveau » tant qu'il y a moins de 3 cotisations", () => expect(niveauTontine(2, 90)).toBe('nouveau'));
  it('bronze, argent, or selon le score', () => {
    expect(niveauTontine(5, 49)).toBe('bronze');
    expect(niveauTontine(5, 50)).toBe('argent');
    expect(niveauTontine(30, 80)).toBe('or');
  });
});
