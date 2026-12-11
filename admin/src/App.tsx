import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api, ErreurApi, jeton, quandDeconnecte, type Moi, type Permission } from './api';
import { NIVEAUX, ROLES, SessionContexte, type Session } from './commun';
import { Demandes, Journal, Likelembas, Photos } from './pages/Activite';
import { Catalogue, Categories } from './pages/Catalogue';
import { FicheVendeur } from './pages/FicheVendeur';
import { Effacement } from './pages/Effacement';
import { Marches } from './pages/Marches';
import { Annonces, Signalements } from './pages/Moderation';
import { Commandes, Comparaison } from './pages/Suivi';
import { Pots } from './pages/Pots';
import { Tableau } from './pages/Tableau';
import { Vendeurs } from './pages/Vendeurs';

interface Rubrique {
  id: string;
  titre: string;
  permission: Permission;
  groupe: string;
  soustitre: string;
  page: () => ReactNode;
}

/** Le menu ne montre que ce que le compte a le droit de faire ; le serveur vérifie de toute façon. */
const RUBRIQUES: Rubrique[] = [
  { id: 'tableau', titre: 'Tableau de bord', permission: 'tableau', groupe: 'Pilotage', soustitre: 'Les chiffres clés de l’activité sur vos marchés.', page: () => <Tableau /> },
  { id: 'comparaison', titre: 'Comparer les marchés', permission: 'voir', groupe: 'Pilotage', soustitre: 'Mettez les marchés côte à côte pour voir où agir.', page: () => <Comparaison /> },
  { id: 'vendeurs', titre: 'Vendeurs', permission: 'voir', groupe: 'Communauté', soustitre: 'Les vendeuses et vendeurs inscrits, leur activité et leurs notes.', page: () => <Vendeurs /> },
  { id: 'signalements', titre: 'Signalements', permission: 'voir', groupe: 'Communauté', soustitre: 'Les alertes à examiner pour garder un marché sain.', page: () => <Signalements /> },
  { id: 'annonces', titre: 'Annonces', permission: 'voir', groupe: 'Communauté', soustitre: 'Écrivez aux vendeurs d’un marché et retrouvez les messages envoyés.', page: () => <Annonces /> },
  { id: 'demandes', titre: 'Demandes', permission: 'voir', groupe: 'Communauté', soustitre: 'Ce que les mamans cherchent, et qui répond.', page: () => <Demandes /> },
  { id: 'photos', titre: 'Photos', permission: 'voir', groupe: 'Communauté', soustitre: 'Les photos de produits à vérifier.', page: () => <Photos /> },
  { id: 'commandes', titre: 'Commandes groupées', permission: 'voir', groupe: 'Activité', soustitre: 'Les achats groupés en cours et terminés.', page: () => <Commandes /> },
  { id: 'likelembas', titre: 'Tontines', permission: 'voir', groupe: 'Activité', soustitre: 'Les tontines : cotisations, scores et retards.', page: () => <Likelembas /> },
  { id: 'pots', titre: 'Pots de tontine', permission: 'voir', groupe: 'Activité', soustitre: 'Les pots remis aux bénéficiaires : confirmer, ou trancher quand le groupe est bloqué.', page: () => <Pots /> },
  { id: 'marches', titre: 'Marchés', permission: 'voir', groupe: 'Référentiel', soustitre: 'Les marchés couverts par Pata Leo.', page: () => <Marches /> },
  { id: 'catalogue', titre: 'Catalogue', permission: 'voir', groupe: 'Référentiel', soustitre: 'Les produits que l’on peut vendre et demander.', page: () => <Catalogue /> },
  { id: 'categories', titre: 'Catégories', permission: 'gerer', groupe: 'Référentiel', soustitre: 'L’organisation du catalogue en familles de produits.', page: () => <Categories /> },
  { id: 'effacement', titre: 'Zone dangereuse', permission: 'effacer', groupe: 'Référentiel', soustitre: 'Remettre Pata Leo à zéro : supprimer toutes les données.', page: () => <Effacement /> },
  { id: 'journal', titre: 'Journal', permission: 'gerer', groupe: 'Référentiel', soustitre: 'Qui a fait quoi dans l’administration.', page: () => <Journal /> },
];

const ICONES: Record<string, string> = {
  tableau: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  comparaison: 'M8 3L4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4',
  vendeurs: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  signalements: 'M4 22V4M4 4h13l-2 4 2 4H4',
  annonces: 'M3 11l18-8v18L3 13v-2zM11 17v4a2 2 0 0 1-4 0v-3',
  demandes: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  photos: 'M3 5h18v14H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 19',
  commandes: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  likelembas: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v12M15 9.5c0-1.4-1.3-2-3-2s-3 .8-3 2 1.3 1.8 3 2 3 .8 3 2-1.3 2-3 2-3-.7-3-2',
  pots: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM8 12l3 3 5-6',
  marches: 'M3 9l1-5h16l1 5M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M5 12v9h14v-9',
  catalogue: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  categories: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  effacement: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6',
  journal: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8',
};

function Icone({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONES[id] ?? ICONES.tableau} />
    </svg>
  );
}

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
            {permises.map((r, i) => (
              <Fragment key={r.id}>
                {(i === 0 || permises[i - 1].groupe !== r.groupe) && <p className="groupe-menu">{r.groupe}</p>}
              <a href={`#/${r.id}`} aria-current={r.id === courante.id ? 'page' : undefined}>
                <Icone id={r.id} />
                {r.titre}
              </a>
              </Fragment>
            ))}
          </nav>
          <div className="compte">
            <div className="avatar" aria-hidden="true">
              {(moi.nom ?? '?').trim().charAt(0).toUpperCase()}
            </div>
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
          <div className="entete-page">
            <small>{courante.groupe}</small>
            <h1>{courante.titre}</h1>
            <p>{courante.soustitre}</p>
          </div>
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

/**
 * Connexion : numéro + PIN. Le code SMS ne sert qu'à certifier le numéro, au premier accès
 * ou quand le PIN est oublié : on crée alors (ou on change) son PIN.
 */
function Connexion({ message, connecte }: { message: string | null; connecte: () => void }) {
  const [telephone, setTelephone] = useState('+243 ');
  const [parSms, setParSms] = useState(false);
  const [codeEnvoye, setCodeEnvoye] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);

  const envoyer = async (e: FormEvent) => {
    e.preventDefault();
    setErreur(null);
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const pin = String(f.get('pin') ?? '').trim();
    if (codeEnvoye && pin !== String(f.get('pin2') ?? '').trim()) {
      setErreur('Les deux PIN ne sont pas identiques.');
      return;
    }
    setAttente(true);
    try {
      if (parSms && !codeEnvoye) {
        await api('/auth/code', { methode: 'POST', corps: { telephone } });
        setCodeEnvoye(true);
      } else {
        const r = await api<{ accessToken: string }>(parSms ? '/auth/verifier' : '/auth/connexion', {
          methode: 'POST',
          corps: parSms ? { telephone, code: String(f.get('code')).trim(), pin } : { telephone, pin },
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

  const retour = () => {
    setParSms(false);
    setCodeEnvoye(false);
    setErreur(null);
  };

  return (
    <div className="connexion">
      <aside className="vitrine">
        <img src="/logo.png" alt="" width="120" height="120" />
        <h2>Pata Leo</h2>
        <p>Le réseau des marchés : chaque vendeuse trouve ses clientes, chaque maman trouve ce qu’elle cherche.</p>
        <ul>
          <li>Suivre l’activité des marchés</li>
          <li>Garder les échanges sains</li>
          <li>Aider les vendeuses à réussir</li>
        </ul>
      </aside>
      <form className="formulaire carte-connexion" onSubmit={envoyer}>
        <div className="marque">
          <img src="/logo.png" alt="" width="56" height="56" />
          <div>
            Pata Leo <span>Administration</span>
          </div>
        </div>
        <h1 className="titre-connexion">Bon retour 👋</h1>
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
        {(!parSms || codeEnvoye) && (
          <>
            <label>
              {codeEnvoye ? 'Créez votre PIN (4 chiffres)' : 'PIN (4 chiffres)'}
              <input name="pin" type="password" inputMode="numeric" pattern="\d{4}" maxLength={4} required autoComplete={codeEnvoye ? 'new-password' : 'current-password'} />
            </label>
            {codeEnvoye && (
              <label>
                Confirmez votre PIN
                <input name="pin2" type="password" inputMode="numeric" pattern="\d{4}" maxLength={4} required autoComplete="new-password" />
              </label>
            )}
          </>
        )}
        <button type="submit" disabled={attente}>
          {parSms && !codeEnvoye ? 'Recevoir le code' : codeEnvoye ? 'Créer mon PIN et entrer' : 'Se connecter'}
        </button>
        {!parSms ? (
          <button type="button" className="lien" onClick={() => setParSms(true)}>
            Premier accès ou PIN oublié ? Recevoir un code SMS
          </button>
        ) : (
          <button type="button" className="lien" onClick={retour}>
            Retour à la connexion par PIN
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
