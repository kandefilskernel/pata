import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, avecParametres, type Moi, type Page, type Parametres, type Permission } from './api';

// --- Session et messages ---------------------------------------------------------

export interface Session {
  moi: Moi;
  peut: (permission: Permission) => boolean;
  annoncer: (message: string, genre?: 'ok' | 'erreur') => void;
  ouvrirVendeur: (id: string) => void;
}

export const SessionContexte = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContexte);
  if (!session) throw new Error('Session absente');
  return session;
}

/** Lance une action (appel au serveur) et annonce son erreur s'il y en a une. */
export function useAction() {
  const { annoncer } = useSession();
  return useCallback(
    async (action: () => Promise<unknown>, succes?: string) => {
      try {
        await action();
        if (succes) annoncer(succes, 'ok');
        return true;
      } catch (erreur) {
        annoncer((erreur as Error).message, 'erreur');
        return false;
      }
    },
    [annoncer],
  );
}

// --- Chargement des données ---------------------------------------------------------

/** Charge une ressource, et la recharge quand le chemin ou les paramètres changent. */
export function useDonnees<T>(chemin: string | null, parametres: Parametres = {}) {
  const url = chemin ? avecParametres(chemin, parametres) : null;
  const [etat, setEtat] = useState<{ donnees: T | null; erreur: string | null; chargement: boolean }>({
    donnees: null,
    erreur: null,
    chargement: Boolean(url),
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) return;
    let actif = true;
    setEtat((e) => ({ ...e, chargement: true, erreur: null }));
    api<T>(url).then(
      (donnees) => actif && setEtat({ donnees, erreur: null, chargement: false }),
      (erreur: Error) => actif && setEtat((e) => ({ ...e, erreur: erreur.message, chargement: false })),
    );
    return () => {
      actif = false;
    };
  }, [url, version]);

  const recharger = useCallback(() => setVersion((v) => v + 1), []);
  return { ...etat, recharger };
}

/** Les valeurs initiales donnent le type des filtres : « false » veut dire un booléen, pas toujours faux. */
type Elargi<F> = { [K in keyof F]: F[K] extends boolean ? boolean : F[K] extends string ? string : F[K] extends number ? number : F[K] };

/** Filtres d'une liste paginée : changer un filtre ramène à la page 1. */
export function useFiltres<I extends Parametres, F extends Parametres = Elargi<I>>(initiaux: I) {
  const [filtres, setFiltres] = useState<F & { page: number }>({ ...(initiaux as unknown as F), page: 1 });
  const changer = useCallback((changements: Partial<F>) => setFiltres((f) => ({ ...f, ...changements, page: 1 })), []);
  const allerA = useCallback((page: number) => setFiltres((f) => ({ ...f, page })), []);
  return { filtres, changer, allerA };
}

/** Valeur qui suit la saisie avec un petit délai, pour ne pas interroger le serveur à chaque lettre. */
export function useDifferee<T>(valeur: T, delai = 300): T {
  const [differee, setDifferee] = useState(valeur);
  useEffect(() => {
    const minuteur = setTimeout(() => setDifferee(valeur), delai);
    return () => clearTimeout(minuteur);
  }, [valeur, delai]);
  return differee;
}

// --- Petits composants ------------------------------------------------------------------

export function Etat({ chargement, erreur }: { chargement: boolean; erreur: string | null }) {
  if (erreur) return <p className="alerte erreur">{erreur}</p>;
  if (chargement) return <p className="discret">Chargement…</p>;
  return null;
}

export function Pagination<T>({ page, allerA }: { page: Page<T> | null; allerA: (n: number) => void }) {
  if (!page) return null;
  const premier = page.total === 0 ? 0 : (page.page - 1) * page.taille + 1;
  const dernier = Math.min(page.page * page.taille, page.total);
  return (
    <nav className="pagination" aria-label="Pages">
      <span>
        {premier}–{dernier} sur {page.total.toLocaleString('fr-FR')}
      </span>
      <button type="button" className="secondaire" disabled={page.page <= 1} onClick={() => allerA(page.page - 1)}>
        ← Précédente
      </button>
      <span>
        Page {page.page} / {page.pages}
      </span>
      <button type="button" className="secondaire" disabled={page.page >= page.pages} onClick={() => allerA(page.page + 1)}>
        Suivante →
      </button>
    </nav>
  );
}

export function Recherche({ valeur, surChange, libelle }: { valeur: string; surChange: (v: string) => void; libelle: string }) {
  const [saisie, setSaisie] = useState(valeur);
  const differee = useDifferee(saisie);
  // surChange change à chaque rendu du parent : on garde le dernier, seule la saisie déclenche.
  const rappel = useRef(surChange);
  rappel.current = surChange;
  const premier = useRef(true);
  useEffect(() => {
    if (premier.current) {
      premier.current = false;
      return;
    }
    rappel.current(differee);
  }, [differee]);
  return (
    <label>
      {libelle}
      <input type="search" value={saisie} onChange={(e) => setSaisie(e.target.value)} maxLength={60} />
    </label>
  );
}

export function Modale({ titre, fermer, children }: { titre: string; fermer: () => void; children: ReactNode }) {
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && fermer();
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [fermer]);
  return (
    <div className="voile" onClick={fermer}>
      <div className="modale" role="dialog" aria-modal="true" aria-label={titre} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{titre}</h2>
          <button type="button" className="secondaire" onClick={fermer} aria-label="Fermer">
            ✕
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function Pastille({ genre, children }: { genre: 'ok' | 'attention' | 'danger' | 'neutre'; children: ReactNode }) {
  return <span className={`pastille ${genre}`}>{children}</span>;
}

// --- Mise en forme -----------------------------------------------------------------------

export const date = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const dateHeure = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const nombre = (n: number | null | undefined, suffixe = '') =>
  n === null || n === undefined ? '—' : `${n.toLocaleString('fr-FR')}${suffixe}`;

export const ROLES: Record<string, string> = {
  vendeur: 'Vendeur',
  grossiste: 'Grossiste',
  comite: 'Comité de marché',
  admin: 'Équipe Pata Leo',
};
/** Ce que fait la personne, choisi à l'inscription (« Je suis… »). */
export const METIERS: Record<string, string> = {
  vendeur: 'Vendeur au marché',
  commissionnaire: 'Commissionnaire (location)',
  terrains: 'Terrains et maisons à vendre',
  transporteur: 'Transporteur',
  artisan: 'Artisan',
};
export const NIVEAUX: Record<string, string> = {
  lecture: 'Lecture seule',
  moderation: 'Modération',
  total: 'Total',
  super: 'Super admin',
};
