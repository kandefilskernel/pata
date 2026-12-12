// Appels au serveur Pata. Le jeton de connexion reste dans l'onglet (sessionStorage) : fermé, il faut se reconnecter.

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const CLE_JETON = 'pata-admin-jeton';

const SERVEUR_INJOIGNABLE =
  'Le serveur Pata Leo ne répond pas. En développement, lancez-le dans backend avec « npm run start:dev » (port 3100), puis réessayez.';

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
  let reponse: Response;
  try {
    reponse = await fetch(BASE + chemin, {
      method: methode,
      headers: {
        ...(corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(j ? { authorization: `Bearer ${j}` } : {}),
      },
      body: corps !== undefined ? JSON.stringify(corps) : undefined,
    });
  } catch {
    throw new ErreurApi(SERVEUR_INJOIGNABLE, 0);
  }
  if (reponse.status === 401 && j) {
    jeton.effacer();
    surDeconnexion();
  }
  const texte = await reponse.text();
  let donnees: { message?: string | string[] } | null = null;
  try {
    donnees = texte ? JSON.parse(texte) : null;
  } catch {
    // Pas du JSON : une page d'erreur d'un relais (proxy, équilibreur), pas une réponse du serveur Pata.
  }
  if (!reponse.ok) {
    // 502, 503, 504 sans message : le relais n'a pas pu joindre le serveur Pata.
    if (!donnees?.message && [502, 503, 504].includes(reponse.status)) throw new ErreurApi(SERVEUR_INJOIGNABLE, reponse.status);
    const message = donnees?.message;
    throw new ErreurApi(
      Array.isArray(message) ? message.join(', ') : message || `Un problème est survenu (erreur ${reponse.status}).`,
      reponse.status,
    );
  }
  return donnees as T;
}

/** Adresse d'une photo servie par le serveur (/fichiers/…). */
export const urlPhoto = (chemin: string) => BASE + chemin;

// --- Types renvoyés par le serveur ------------------------------------------------

export type Permission = 'tableau' | 'voir' | 'moderer' | 'gerer' | 'effacer';
export type Role = 'vendeur' | 'grossiste' | 'comite' | 'admin';
export type Metier = 'vendeur' | 'commissionnaire' | 'terrains' | 'transporteur' | 'artisan';
export type NiveauAdmin = 'lecture' | 'moderation' | 'total' | 'super';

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
  metier: Metier;
  /** Ville donnée par les métiers sans marché (commissionnaire, transporteur…). */
  ville: string | null;
  role: Role;
  niveauAdmin: NiveauAdmin | null;
  suspendu: boolean;
  suspenduJusquA: string | null;
  reseauActif: boolean;
  creeLe: string;
  derniereActivite: string | null;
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
  /** Score de tontine (0 à 100), toutes tontines confondues. */
  scoreTontine: {
    cotisations: number;
    enRetard: number;
    rejetes: number;
    score: number;
    niveau: 'nouveau' | 'bronze' | 'argent' | 'or';
  } | null;
  stock: { produit: string; etat: string; prixIndicatif: number | null; photo: string | null; misAJourLe: string }[];
  demandes: { id: string; produit: string; statut: string; photo: string | null; creeLe: string }[];
  notes: { valeur: number; commentaire: string | null; auteur: string | null; creeLe: string }[];
  motifSuspension: string | null;
  signalementsOuverts: number;
}

export interface NoteInterne {
  id: string;
  texte: string;
  admin: string | null;
  creeLe: string;
}

export interface Annonce {
  id: string;
  genre: 'annonce' | 'avertissement';
  message: string;
  marche: string | null;
  vendeurId: string | null;
  vendeur: string | null;
  admin: string | null;
  destinataires: number | null;
  creeLe: string;
}

export type MotifSignalement = 'photo_choquante' | 'malhonnete' | 'autre';

export interface SignalementGroupe {
  cible: 'photo' | 'vendeur';
  photoUrl: string | null;
  vendeurId: string | null;
  vendeur: string | null;
  marche: string | null;
  suspendu: boolean | null;
  nombre: number;
  motifs: MotifSignalement[];
  commentaires: string[] | null;
  premierLe: string;
  dernierLe: string;
  decision: string | null;
  traiteLe: string | null;
}

export interface SignalementDetail {
  id: string;
  auteur: string | null;
  auteurId: string;
  motif: MotifSignalement;
  commentaire: string | null;
  statut: string;
  creeLe: string;
}

export interface MarcheCompare {
  id: string;
  nom: string;
  ville: string;
  vendeurs: number;
  reseau: number;
  actifs: number;
  demandes: number;
  satisfaites: number;
  demandesAvant: number;
  partSatisfaites: number | null;
  partStocksAJour: number | null;
}

export interface CommandeLigne {
  id: string;
  produit: string;
  unite: string | null;
  marche: string;
  createurId: string;
  createur: string | null;
  grossisteId: string;
  grossiste: string | null;
  statut: 'ouverte' | 'envoyee' | 'livree' | 'annulee';
  dateLimite: string;
  prixUnitaire: number | null;
  creeLe: string;
  participants: number;
  quantite: number;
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
  ordreTire: boolean;
  amendeParJour: number | null;
  caisseSociale: number | null;
  cycle: number;
  membres: {
    vendeurId: string;
    nom: string | null;
    telephone: string;
    ordre: number;
    /** 1 = demi-part, 2 = une part, 4 = deux parts. */
    demiParts: number;
    tours: number[];
    reglesAcceptees: boolean;
  }[];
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

export interface RemisePot {
  id: string;
  likelembaId: string;
  groupe: string;
  tour: number;
  beneficiaireId: string;
  beneficiaire: string;
  remetteurId: string;
  remetteur: string;
  montant: number;
  devise: 'CDF' | 'USD';
  mode: 'mobile_money' | 'especes';
  operateur: 'mpesa' | 'airtel' | 'orange' | null;
  referenceTransaction: string | null;
  statut: 'declaree' | 'recue' | 'contestee';
  motifLitige: string | null;
  trancheLe: string | null;
  recueLe: string | null;
  creeLe: string;
}
