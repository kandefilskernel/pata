import type { Devise } from '../db/schema.js';

/** 5000 CDF → « 5 000 FC » ; 20 USD → « 20 $ ». */
export function argent(montant: number, devise: Devise): string {
  return `${montant.toLocaleString('fr-FR')} ${devise === 'USD' ? '$' : 'FC'}`;
}
