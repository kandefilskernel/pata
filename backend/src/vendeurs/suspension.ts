import type { Vendeur } from '../db/schema.js';

/**
 * Un compte est suspendu (section 11) jusqu'à nouvel ordre, ou jusqu'à une date : passé cette date,
 * il retrouve l'accès tout de suite, même avant que la tâche planifiée ne lève la suspension en base.
 */
export function estSuspendu(v: Pick<Vendeur, 'suspendu' | 'suspenduJusquA'>, maintenant = new Date()): boolean {
  return v.suspendu && (v.suspenduJusquA === null || v.suspenduJusquA > maintenant);
}

/** Suspension arrivée à son terme, à lever en base. */
export function suspensionEchue(v: Pick<Vendeur, 'suspendu' | 'suspenduJusquA'>, maintenant = new Date()): boolean {
  return v.suspendu && !estSuspendu(v, maintenant);
}
