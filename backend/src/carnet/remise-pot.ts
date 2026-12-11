/**
 * Ce que l'organisatrice doit remettre à chaque bénéficiaire d'un tour.
 *
 * Les cotisants paient le bénéficiaire ou l'organisatrice. Ce qu'un bénéficiaire a déjà reçu directement est
 * prouvé par la double validation du paiement : il reste à lui remettre le reste du pot. À un tour partagé
 * (deux demi-parts) le pot se coupe en deux. L'organisatrice qui est elle-même bénéficiaire garde sa part.
 */
export interface PaiementDuTour {
  receveurId: string;
  montant: number;
  statut: 'declare' | 'valide' | 'conteste' | 'rejete';
}

export function potARemettre(options: {
  beneficiaires: readonly string[];
  organisatriceId: string;
  paiements: readonly PaiementDuTour[];
}): Map<string, number> {
  const { beneficiaires, organisatriceId } = options;
  const valides = options.paiements.filter((p) => p.statut === 'valide');
  const total = valides.reduce((somme, p) => somme + p.montant, 0);
  const part = beneficiaires.length === 0 ? 0 : Math.floor(total / beneficiaires.length);
  const dus = new Map<string, number>();
  for (const id of beneficiaires) {
    if (id === organisatriceId) continue;
    const dejaRecu = valides.filter((p) => p.receveurId === id).reduce((somme, p) => somme + p.montant, 0);
    const du = part - dejaRecu;
    if (du > 0) dus.set(id, du);
  }
  return dus;
}
