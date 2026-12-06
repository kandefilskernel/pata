// Appels au serveur Pata. Le jeton de connexion reste dans l'onglet (sessionStorage) : fermé, il faut se reconnecter.

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const CLE_JETON = 'pata-admin-jeton';

export class ErreurApi extends Error {
  constructor(
    message: string,
    readonly statut: number,
  ) {
    super(message);
  }
}

let surDeconnexion: () => void = () => {};
export function quandDeconnecte(action: () => void) {
  surDeconnexion = action;
}

export const jeton = {
  lire: () => sessionStorage.getItem(CLE_JETON),
  ecrire: (valeur: string) => sessionStorage.setItem(CLE_JETON, valeur),
  effacer: () => sessionStorage.removeItem(CLE_JETON),
};

export type Parametres = Record<string, string | number | boolean | null | undefined>;

export function avecParametres(chemin: string, parametres: Parametres = {}): string {
  const p = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(parametres)) {
    if (valeur !== undefined && valeur !== null && valeur !== '' && valeur !== false) p.set(cle, String(valeur));
  }
  const texte = p.toString();
  return texte ? `${chemin}?${texte}` : chemin;
}

export async function api<T>(chemin: string, { methode = 'GET', corps }: { methode?: string; corps?: unknown } = {}): Promise<T> {
  const j = jeton.lire();
  const reponse = await fetch(BASE + chemin, {
    method: methode,
    headers: {
      ...(corps !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(j ? { authorization: `Bearer ${j}` } : {}),
    },
    body: corps !== undefined ? JSON.stringify(corps) : undefined,
  });
  if (reponse.status === 401 && j) {
    jeton.effacer();
    surDeconnexion();
  }
  const texte = await reponse.text();
  const donnees = texte ? JSON.parse(texte) : null;
  if (!reponse.ok) {
    const message = donnees?.message;
    throw new ErreurApi(Array.isArray(message) ? message.join(', ') : message || 'Un problème est survenu.', reponse.status);
  }
  return donnees as T;
}

/** Adresse d'une photo servie par le serveur (/fichiers/…). */
export const urlPhoto = (chemin: string) => BASE + chemin;

// --- Types renvoyés par le serveur ------------------------------------------------

export type Permission = 'tableau' | 'voir' | 'moderer' | 'gerer';
export type Role = 'vendeur' | 'grossiste' | 'comite' | 'admin';
export type NiveauAdmin = 'lecture' | 'moderation' | 'total';

export interface Moi {
  id: string;
  nom: string | null;
  role: Role;
  niveauAdmin: NiveauAdmin | null;
  marcheId: string | null;
  permissions: Permission[];
}

export interface Page<T> {
  elements: T[];
  total: number;
  page: number;
  taille: number;
  pages: number;
}

export interface Marche {
  id: string;
  nom: string;
  ville: string;
  zone: string | null;
  vendeurs: number;
}

export interface VendeurLigne {
  id: string;
  nom: string | null;
  telephone: string;
  marche: string | null;
  marcheId: string | null;
  categoriePrincipale: string | null;
  role: Role;
  niveauAdmin: NiveauAdmin | null;
  suspendu: boolean;
  reseauActif: boolean;
  creeLe: string;
  moyenne: number | null;
  nombreNotes: number;
  mauvaisesNotes: number;
  aExaminer: boolean;
}

export interface FicheVendeur extends Omit<VendeurLigne, 'moyenne' | 'nombreNotes' | 'mauvaisesNotes' | 'aExaminer'> {
  emplacement: string | null;
  photoEtal: string | null;
  langue: string;
  heuresOuverture: string | null;
  reputation: { moyenne: number | null; nombreNotes: number; vendeurFiable: boolean } | null;
  likelembas: number;
  stock: { produit: string; etat: string; prixIndicatif: number | null; photo: string | null; misAJourLe: string }[];
  demandes: { id: string; produit: string; statut: string; photo: string | null; creeLe: string }[];
  notes: { valeur: number; commentaire: string | null; auteur: string | null; creeLe: string }[];
}

export interface Produit {
  id: string;
  nom: string;
  categorie: string | null;
  unite: string | null;
  stocks: number;
  demandes: number;
}

export interface Categorie {
  id: string;
  nom: string;
}

export interface DemandeLigne {
  id: string;
  produit: string;
  vendeurId: string;
  vendeur: string | null;
  marche: string | null;
  statut: 'ouverte' | 'satisfaite' | 'expiree';
  diffuseeAuReseau: boolean;
  photo: string | null;
  creeLe: string;
  reponsesOui: number;
}

export interface Photo {
  type: 'stock' | 'demande' | 'etal';
  id: string;
  url: string;
  produit: string | null;
  vendeurId: string;
  vendeur: string | null;
  marcheId: string | null;
  date: string;
}

export interface LikelembaLigne {
  id: string;
  nom: string;
  organisatrice: string | null;
  organisatriceId: string;
  montant: number;
  devise: 'CDF' | 'USD';
  frequence: 'jour' | 'semaine' | 'mois';
  debut: string;
  creeLe: string;
  membres: number;
  litiges: number;
}

export interface LikelembaDetail {
  id: string;
  nom: string;
  organisatrice: string | null;
  montant: number;
  devise: string;
  frequence: string;
  debut: string;
  regles: string | null;
  membres: { vendeurId: string; nom: string | null; telephone: string; ordre: number; reglesAcceptees: boolean }[];
  paiements: {
    id: string;
    tour: number;
    payeur: string | null;
    receveur: string | null;
    montant: number;
    devise: string;
    mode: string;
    operateur: string | null;
    statut: 'declare' | 'valide' | 'conteste' | 'rejete';
    codeEchoue: boolean;
    motifLitige: string | null;
    creeLe: string;
  }[];
}

export interface EntreeJournal {
  id: string;
  adminId: string | null;
  admin: string | null;
  action: string;
  cibleType: string;
  cibleId: string | null;
  details: Record<string, unknown> | null;
  creeLe: string;
}

export interface Tableau {
  marcheId: string | null;
  jours: number;
  indicateurs: Record<string, number | null>;
  produitsDemandes: { produit: string; demandes: number; satisfaites: number }[];
  ruptures: { produit: string; fini: number; peu: number; jEnAi: number }[];
  parJour: { jour: string; demandes: number }[];
}
