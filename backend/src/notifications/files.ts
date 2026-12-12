/** Files de messages (architecture, section 1) : le travail lourd se fait en arrière-plan. */
export const FILE_DIFFUSION = 'diffusion';
export const FILE_TACHES = 'taches';

/** Messages envoyés aux vendeurs, chacun traité en arrière-plan avec réessais. */
export const MESSAGE = {
  /** « Prévenir tout le réseau » */
  diffuser: 'diffuser',
  /** Un collègue répond « J'en ai » à ma demande */
  reponse: 'reponse',
  /** Un collègue m'envoie un client : à confirmer */
  recommandation: 'recommandation',
  /** Le collègue a confirmé (ou non) la vente */
  confirmation: 'confirmation',
  /** « Il vous reste peu d'huile, 3 vendeurs en ont » */
  penurie: 'penurie',
  // Étape 3 : commandes groupées
  commandeOuverte: 'commande-ouverte',
  commandeEnvoyee: 'commande-envoyee',
  commandePrix: 'commande-prix',
  commandeLivree: 'commande-livree',
  commandeAnnulee: 'commande-annulee',
  /** L'équipe Pata a annulé une commande groupée (administration) */
  commandeAnnuleeEquipe: 'commande-annulee-equipe',
  /** Annonce de l'équipe Pata à un marché ou à tous, ou avertissement à une vendeuse */
  annonce: 'annonce',
  // Prêts de marchandise entre vendeurs
  /** Un collègue me prête : je confirme que j'ai reçu */
  pret: 'pret',
  /** L'emprunteur a confirmé (ou non) */
  pretReponse: 'pret-reponse',
  /** Le prêteur a noté que c'est rendu */
  pretRendu: 'pret-rendu',
  /** On m'a ajouté à une likelemba */
  likelemba: 'likelemba',
  /** Paiement de cotisation déclaré, validé, contesté ou rejeté */
  paiementLikelemba: 'paiement-likelemba',
  /** Échange de tour, remplacement, caisse sociale : un message court à quelques membres */
  infoLikelemba: 'info-likelemba',
  /** « Je cherche une maison à Matete » : les commissionnaires qui couvrent ce quartier sont prévenus */
  logement: 'logement',
  /** Un commissionnaire répond à une demande de logement : la personne est prévenue */
  reponseLogement: 'reponse-logement',
} as const;

export interface TravailLogement {
  demandeLogementId: string;
}
export interface TravailReponseLogement {
  reponseLogementId: string;
}

export interface TravailInfoLikelemba {
  likelembaId: string;
  vendeurIds: string[];
  titre: string;
  corps: string;
}

export interface TravailAnnonce {
  annonceId: string;
}

export interface TravailPaiementLikelemba {
  paiementId: string;
}

export interface TravailLikelemba {
  likelembaId: string;
}

export interface TravailPret {
  pretId: string;
}

export interface TravailCommande {
  commandeId: string;
}

export interface TravailDiffusion {
  demandeId: string;
}
export interface TravailReponse {
  reponseId: string;
}
export interface TravailRecommandation {
  recommandationId: string;
}
export interface TravailPenurie {
  vendeurId: string;
  produitId: string;
}

/** Options communes : réessais, et nettoyage de Redis pour qu'il ne grossisse pas sans fin. */
export const OPTIONS_TRAVAIL = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: 1_000,
  removeOnFail: 5_000,
} as const;
