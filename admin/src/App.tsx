import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api, ErreurApi, jeton, quandDeconnecte, type Moi, type Permission } from './api';
import { NIVEAUX, ROLES, SessionContexte, type Session } from './commun';
import { Demandes, Journal, Likelembas, Photos } from './pages/Activite';
import { Catalogue, Categories } from './pages/Catalogue';
import { FicheVendeur } from './pages/FicheVendeur';
import { Marches } from './pages/Marches';
import { Annonces, Signalements } from './pages/Moderation';
import { Commandes, Comparaison } from './pages/Suivi';
import { Tableau } from './pages/Tableau';
import { Vendeurs } from './pages/Vendeurs';

interface Rubrique {
  id: string;
  titre: string;
  permission: Permission;
  page: () => ReactNode;
}

/** Le menu ne montre que ce que le compte a le droit de faire ; le serveur vérifie de toute façon. */
const RUBRIQUES: Rubrique[] = [
  { id: 'tableau', titre: 'Tableau de bord', permission: 'tableau', page: () => <Tableau /> },
  { id: 'comparaison', titre: 'Comparer les marchés', permission: 'voir', page: () => <Comparaison /> },
  { id: 'vendeurs', titre: 'Vendeurs', permission: 'voir', page: () => <Vendeurs /> },
  { id: 'signalements', titre: 'Signalements', permission: 'voir', page: () => <Signalements /> },
  { id: 'annonces', titre: 'Annonces', permission: 'voir', page: () => <Annonces /> },
  { id: 'demandes', titre: 'Demandes', permission: 'voir', page: () => <Demandes /> },
  { id: 'photos', titre: 'Photos', permission: 'voir', page: () => <Photos /> },
  { id: 'commandes', titre: 'Commandes groupées', permission: 'voir', page: () => <Commandes /> },
  { id: 'likelembas', titre: 'Tontines', permission: 'voir', page: () => <Likelembas /> },
  { id: 'marches', titre: 'Marchés', permission: 'voir', page: () => <Marches /> },
  { id: 'catalogue', titre: 'Catalogue', permission: 'voir', page: () => <Catalogue /> },
  { id: 'categories', titre: 'Catégories', permission: 'gerer', page: () => <Categories /> },
  { id: 'journal', titre: 'Journal', permission: 'gerer', page: () => <Journal /> },
];

const rubriqueDuLien = () => location.hash.replace(/^#\/?/, '') || 'tableau';

export function App() {
  const [moi, setMoi] = useState<Moi | null>(null);
  const [verification, setVerification] = useState(Boolean(jeton.lire()));
  const [message, setMessage] = useState<{ texte: string; genre: 'ok' | 'erreur' } | null>(null);
  const [rubrique, setRubrique] = useState(rubriqueDuLien);
  const [vendeurOuvert, setVendeurOuvert] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const deconnecter = useCallback(() => {
    jeton.effacer();
    setMoi(null);
  }, []);

  const charger = useCallback(async () => {
    try {
      setMoi(await api<Moi>('/admin/moi'));
    } catch (erreur) {
      jeton.effacer();
      setMessage({
        texte: erreur instanceof ErreurApi && erreur.statut === 403 ? 'Ce compte n’a pas accès à l’administration.' : (erreur as Error).message,
        genre: 'erreur',
      });
    } finally {
      setVerification(false);
    }
  }, []);

  useEffect(() => {
    quandDeconnecte(deconnecter);
    if (jeton.lire()) void charger();
  }, [charger, deconnecter]);

  useEffect(() => {
    const suivre = () => setRubrique(rubriqueDuLien());
    window.addEventListener('hashchange', suivre);
    return () => window.removeEventListener('hashchange', suivre);
  }, []);

  useEffect(() => {
    if (!message || message.genre === 'erreur') return;
    const minuteur = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(minuteur);
  }, [message]);

  const session = useMemo<Session | null>(
    () =>
      moi && {
        moi,
        peut: (p) => moi.permissions.includes(p),
        annoncer: (texte, genre = 'ok') => setMessage({ texte, genre }),
        ouvrirVendeur: (id) => (moi.permissions.includes('voir') ? setVendeurOuvert(id) : undefined),
      },
    [moi],
  );

  if (verification) return <p className="discret centre">Chargement…</p>;

  if (!session || !moi) {
    return (
      <Connexion
        message={message?.texte ?? null}
        connecte={() => {
          setMessage(null);
          void charger();
        }}
      />
    );
  }

  const permises = RUBRIQUES.filter((r) => session.peut(r.permission));
  const courante = permises.find((r) => r.id === rubrique) ?? permises[0];

  return (
    <SessionContexte.Provider value={session}>
      <div className="coque">
        <aside>
          <div className="marque">
            <img src="/logo.png" alt="" width="44" height="44" />
            <div>
              Pata Leo <span>Administration</span>
            </div>
          </div>
          <nav>
            {permises.map((r) => (
              <a key={r.id} href={`#/${r.id}`} aria-current={r.id === courante.id ? 'page' : undefined}>
                {r.titre}
              </a>
            ))}
          </nav>
          <div className="compte">
            <strong>{moi.nom ?? 'Sans nom'}</strong>
            <span>
              {ROLES[moi.role]}
              {moi.niveauAdmin ? ` · ${NIVEAUX[moi.niveauAdmin]}` : ''}
            </span>
            <button type="button" className="secondaire petit" onClick={deconnecter}>
              Se déconnecter
            </button>
            <div className="oeuvre">
              <span>Une œuvre de</span>
              <img src="/mchango-blanc.svg" alt="Mchango" height="26" />
            </div>
          </div>
        </aside>
        <main>
          <h1>{courante.titre}</h1>
          {message && (
            <p className={`alerte ${message.genre}`} role="status">
              {message.texte}
              <button type="button" className="fermer" onClick={() => setMessage(null)} aria-label="Fermer le message">
                ✕
              </button>
            </p>
          )}
          <div key={`${courante.id}-${version}`}>{courante.page()}</div>
        </main>
      </div>
      {vendeurOuvert && (
        <FicheVendeur id={vendeurOuvert} fermer={() => setVendeurOuvert(null)} apresChangement={() => setVersion((v) => v + 1)} />
      )}
    </SessionContexte.Provider>
  );
}

/** Connexion par code SMS, comme dans l'application. */
function Connexion({ message, connecte }: { message: string | null; connecte: () => void }) {
  const [telephone, setTelephone] = useState('+243 ');
  const [codeEnvoye, setCodeEnvoye] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);

  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    setErreur(null);
    setAttente(true);
    const f = new FormData(e.currentTarget as HTMLFormElement);
    try {
      if (!codeEnvoye) {
        await api('/auth/code', { methode: 'POST', corps: { telephone } });
        setCodeEnvoye(true);
      } else {
        const r = await api<{ accessToken: string }>('/auth/verifier', {
          methode: 'POST',
          corps: { telephone, code: String(f.get('code')).trim() },
        });
        jeton.ecrire(r.accessToken);
        connecte();
      }
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setAttente(false);
    }
  };

  return (
    <div className="connexion">
      <form className="formulaire carte-connexion" onSubmit={envoyer}>
        <div className="marque">
          <img src="/logo.png" alt="" width="56" height="56" />
          <div>
            Pata Leo <span>Administration</span>
          </div>
        </div>
        <p className="discret">Réservé à l’équipe Pata Leo et aux comités de marché.</p>
        {(erreur ?? message) && <p className="alerte erreur">{erreur ?? message}</p>}
        <label>
          Numéro de téléphone
          <input type="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} required autoComplete="tel" disabled={codeEnvoye} />
        </label>
        {codeEnvoye && (
          <label>
            Code reçu par SMS
            <input name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} required autoComplete="one-time-code" autoFocus />
          </label>
        )}
        <button type="submit" disabled={attente}>
          {codeEnvoye ? 'Se connecter' : 'Recevoir le code'}
        </button>
        {codeEnvoye && (
          <button type="button" className="lien" onClick={() => setCodeEnvoye(false)}>
            Changer de numéro
          </button>
        )}
        <div className="oeuvre oeuvre-connexion">
          <span>Une œuvre de</span>
          <img src="/mchango.svg" alt="Mchango" height="30" />
        </div>
      </form>
    </div>
  );
}
