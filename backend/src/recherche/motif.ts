/** Motif ILIKE « contient », avec les caractères spéciaux du client neutralisés. */
export function motifRecherche(texte: string): string {
  return `%${texte.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Section 9.4 : un stock non mis à jour depuis plus d'une journée est signalé comme peu fiable. */
export function estPeuFiable(misAJourLe: Date, maintenant = new Date()): boolean {
  return maintenant.getTime() - misAJourLe.getTime() > 24 * 60 * 60_000;
}
