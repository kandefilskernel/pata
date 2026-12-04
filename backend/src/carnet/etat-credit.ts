/** Fuseau du marché pilote (Lubumbashi) : les échéances sont des jours de ce fuseau. */
export const FUSEAU = 'Africa/Lubumbashi';

export type EtatCredit = 'solde' | 'en_retard' | 'aujourdhui' | 'a_payer';

/** Le jour (AAAA-MM-JJ) à Lubumbashi pour un instant donné. */
export function jourLocal(instant: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU }).format(instant);
}

/**
 * Où en est un crédit client : soldé, en retard, à payer aujourd'hui, ou à payer plus tard.
 * Les jours AAAA-MM-JJ se comparent comme des textes.
 */
export function etatCredit(montant: number, paye: number, echeance: string | null, aujourdhui: string): EtatCredit {
  if (paye >= montant) return 'solde';
  if (!echeance || echeance > aujourdhui) return 'a_payer';
  return echeance === aujourdhui ? 'aujourdhui' : 'en_retard';
}
