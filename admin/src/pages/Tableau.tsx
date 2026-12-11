import { useState } from 'react';
import type { Tableau as TableauDonnees } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, nombre, useDonnees, useSession } from '../commun';

const TONS = ['vert', 'bleu', 'violet', 'orange', 'vert', 'bleu', 'violet', 'orange', 'rose', 'vert'];
const PICTOS = [
  'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  'M13 2L3 14h9l-1 8 10-12h-9z',
  'M5 12a7 7 0 0 1 14 0M2 12a10 10 0 0 1 20 0M12 12v.01',
  'M20 6L9 17l-5-5',
  'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4L12 14l-3-3',
  'M14 9V5a3 3 0 0 0-3-3l-4 9v11h11a2 2 0 0 0 2-1.7l1.4-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3',
  'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  'M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5L7 14.5l-5-5 7-1z',
  'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
];

const INDICATEURS: [string, string, string?][] = [
  ['vendeursInscrits', 'vendeurs inscrits'],
  ['vendeursActifsSemaine', 'actifs cette semaine'],
  ['reseauActif', 'réseau activé'],
  ['partStocksAJour', 'stocks à jour aujourd’hui', ' %'],
  ['demandes', 'demandes lancées'],
  ['partDemandesSatisfaites', 'demandes satisfaites', ' %'],
  ['reponsesOui', 'réponses « J’en ai »'],
  ['ventesSauvees', 'ventes sauvées'],
  ['noteMoyenne', 'note moyenne / 5'],
  ['commandesGroupees', 'commandes groupées'],
];

/** Tableaux de bord de la demande (section 5.3) et indicateurs de réussite (section 13). Chiffres agrégés seulement. */
export function Tableau() {
  const { moi } = useSession();
  const comite = moi.role === 'comite';
  const [marcheId, setMarcheId] = useState('');
  const [jours, setJours] = useState(30);
  const { donnees: t, chargement, erreur } = useDonnees<TableauDonnees>('/admin/tableau', {
    marcheId: comite ? undefined : marcheId,
    jours,
  });
  const max = Math.max(1, ...(t?.parJour.map((j) => j.demandes) ?? []));

  return (
    <section>
      <div className="filtres">
        {!comite && <ChoixMarche valeur={marcheId} surChange={setMarcheId} tous="Tous les marchés" />}
        <label>
          Période
          <select value={jours} onChange={(e) => setJours(Number(e.target.value))}>
            <option value={7}>7 jours</option>
            <option value={30}>30 jours</option>
            <option value={90}>90 jours</option>
            <option value={365}>1 an</option>
          </select>
        </label>
      </div>
      <Etat chargement={chargement && !t} erreur={erreur} />
      {t && (
        <>
          <div className="grille-cartes">
            {INDICATEURS.map(([cle, libelle, suffixe], i) => (
              <div className={`carte ton-${TONS[i]}`} key={cle}>
                <span className="puce" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d={PICTOS[i]} />
                  </svg>
                </span>
                <div className="valeur">{nombre(t.indicateurs[cle], suffixe)}</div>
                <div className="libelle">{libelle}</div>
              </div>
            ))}
          </div>

          <h3>Demandes par jour</h3>
          <div className="barres" role="img" aria-label="Nombre de demandes par jour">
            {t.parJour.map((j) => (
              <div key={j.jour} style={{ height: `${(j.demandes / max) * 100}%` }} title={`${j.jour} : ${j.demandes} demande(s)`} />
            ))}
          </div>
          {t.parJour.length > 1 && (
            <div className="axe-dates">
              <span>{t.parJour[0].jour}</span>
              <span>{t.parJour[t.parJour.length - 1].jour}</span>
            </div>
          )}

          <div className="deux-colonnes">
            <div className="panneau">
              <h3>Produits les plus demandés</h3>
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="nombre">Demandes</th>
                    <th className="nombre">Satisfaites</th>
                  </tr>
                </thead>
                <tbody>
                  {t.produitsDemandes.length === 0 && (
                    <tr>
                      <td colSpan={3} className="discret">Aucune demande sur la période.</td>
                    </tr>
                  )}
                  {t.produitsDemandes.map((p) => (
                    <tr key={p.produit}>
                      <td>{p.produit}</td>
                      <td className="nombre">{p.demandes}</td>
                      <td className="nombre">{p.satisfaites}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panneau">
              <h3>Ruptures en ce moment</h3>
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="nombre">Fini</th>
                    <th className="nombre">Peu</th>
                    <th className="nombre">J’en ai</th>
                  </tr>
                </thead>
                <tbody>
                  {t.ruptures.length === 0 && (
                    <tr>
                      <td colSpan={4} className="discret">Aucune rupture signalée.</td>
                    </tr>
                  )}
                  {t.ruptures.map((r) => (
                    <tr key={r.produit}>
                      <td>{r.produit}</td>
                      <td className="nombre">{r.fini}</td>
                      <td className="nombre">{r.peu}</td>
                      <td className="nombre">{r.jEnAi}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="discret">Chiffres agrégés uniquement : aucun nom ni numéro de vendeur.</p>
        </>
      )}
    </section>
  );
}
