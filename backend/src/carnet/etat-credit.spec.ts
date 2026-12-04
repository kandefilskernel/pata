import { describe, expect, it } from 'vitest';
import { etatCredit, jourLocal } from './etat-credit.js';

describe('etatCredit', () => {
  const aujourdhui = '2026-12-04';

  it('est soldé dès que tout est payé', () => {
    expect(etatCredit(5000, 5000, '2026-12-01', aujourdhui)).toBe('solde');
  });

  it('reste à payer sans échéance, ou avant l’échéance', () => {
    expect(etatCredit(5000, 2000, null, aujourdhui)).toBe('a_payer');
    expect(etatCredit(5000, 0, '2026-12-05', aujourdhui)).toBe('a_payer');
  });

  it('est à payer aujourd’hui le jour de l’échéance, puis en retard', () => {
    expect(etatCredit(5000, 0, '2026-12-04', aujourdhui)).toBe('aujourdhui');
    expect(etatCredit(5000, 4999, '2026-12-03', aujourdhui)).toBe('en_retard');
  });
});

describe('jourLocal', () => {
  it('donne le jour de Lubumbashi (UTC+2)', () => {
    expect(jourLocal(new Date('2026-12-04T22:30:00Z'))).toBe('2026-12-05');
    expect(jourLocal(new Date('2026-12-04T21:59:00Z'))).toBe('2026-12-04');
  });
});
