/** « Matete, quartier Mbomu » → ['matete', 'quartier mbomu'] : sans accents ni majuscules, un mot ou groupe par virgule. */
function morceaux(texte: string): string[] {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[,;/]+/)
    .map((m) => m.trim())
    .filter((m) => m.length >= 3);
}

/**
 * Le commissionnaire couvre-t-il ce quartier ? Ses quartiers sont un texte libre (« Matete, Lemba, Ngaba »),
 * celui de la demande aussi (« Matete Mbomu ») : un quartier est couvert quand l'un contient l'autre,
 * ou quand ils partagent un mot d'au moins 4 lettres.
 */
export function couvreQuartier(couverts: string | null, demande: string): boolean {
  if (!couverts) return false;
  const miens = morceaux(couverts);
  const voulus = morceaux(demande);
  const mots = (liste: string[]) => liste.flatMap((m) => m.split(/\s+/)).filter((w) => w.length >= 4);
  return (
    voulus.some((v) => miens.some((m) => m.includes(v) || v.includes(m))) ||
    mots(voulus).some((w) => mots(miens).includes(w))
  );
}
