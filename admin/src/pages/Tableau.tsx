import { useState } from 'react';
import type { Tableau as TableauDonnees } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, nombre, useDonnees, useSession } from '../commun';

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
            {INDICATEURS.map(([cle, libelle, suffixe]) => (
              <div className="carte" key={cle}>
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

          <div className="deux-colonnes">
            <div>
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
            <div>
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
