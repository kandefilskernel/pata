import { api, type Page, type RemisePot } from '../api';
import { Etat, Pagination, Pastille, dateHeure, nombre, useAction, useDonnees, useFiltres, useSession } from '../commun';

const ETATS = { contestee: 'Contestés', declaree: 'En attente du bénéficiaire', recue: 'Confirmés' } as const;
const MODES = { mobile_money: 'Mobile Money', especes: 'Espèces' } as const;

/**
 * Remise des pots de tontine. Un bénéficiaire qui ne confirme pas (ou conteste) bloque le groupe : l'équipe, qui n'est
 * partie prenante ni de l'un ni de l'autre, écoute les deux puis tranche. Chaque décision est écrite au journal.
 */
export function Pots() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ statut: 'contestee', taille: 25 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<RemisePot>>('/admin/remises', filtres);

  const trancher = (r: RemisePot, decision: 'valider' | 'rejeter') => {
    const question =
      decision === 'valider'
        ? `Clore le pot du tour ${r.tour} de « ${r.groupe} » : ${r.beneficiaire} a bien reçu ${nombre(r.montant)} ${r.devise} ? Le groupe pourra continuer.`
        : `Refuser cette remise ? ${r.remetteur} devra la redéclarer avec une autre preuve, et le groupe reste bloqué.`;
    if (!confirm(question)) return;
    const note = prompt('Pourquoi ? (obligatoire, inscrit au journal)')?.trim();
    if (!note || note.length < 3) return;
    void agir(async () => {
      await api(`/admin/remises/${r.id}/trancher`, { methode: 'POST', corps: { decision, note } });
      recharger();
    }, decision === 'valider' ? 'Pot clos : le groupe peut continuer.' : 'Remise refusée.');
  };

  return (
    <section>
      <div className="filtres">
        <label>
          État
          <select value={filtres.statut} onChange={(e) => changer({ statut: e.target.value })}>
            {Object.entries(ETATS).map(([valeur, libelle]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Groupe</th>
            <th className="nombre">Tour</th>
            <th>Remis par</th>
            <th>À</th>
            <th className="nombre">Montant</th>
            <th>Preuve</th>
            <th>Depuis</th>
            {filtres.statut !== 'recue' && peut('moderer') && <th />}
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={8} className="discret">
                {filtres.statut === 'recue' ? 'Aucun pot confirmé.' : 'Rien à trancher.'}
              </td>
            </tr>
          )}
          {donnees?.elements.map((r) => (
            <tr key={r.id} className={r.statut === 'contestee' ? 'a-examiner' : undefined}>
              <td>{r.groupe}</td>
              <td className="nombre">{r.tour}</td>
              <td>
                <button type="button" className="lien" onClick={() => ouvrirVendeur(r.remetteurId)}>
                  {r.remetteur}
                </button>
              </td>
              <td>
                <button type="button" className="lien" onClick={() => ouvrirVendeur(r.beneficiaireId)}>
                  {r.beneficiaire}
                </button>
              </td>
              <td className="nombre">
                {nombre(r.montant)} {r.devise}
              </td>
              <td>
                {MODES[r.mode]}
                {r.operateur ? ` · ${r.operateur}` : ''}
                {r.referenceTransaction && <div className="discret">{r.referenceTransaction}</div>}
                {r.statut === 'contestee' && <Pastille genre="danger">Conteste</Pastille>}
                {r.motifLitige && <div className="discret">{r.motifLitige}</div>}
                {r.trancheLe && <div className="discret">Tranché par l’équipe le {dateHeure(r.trancheLe)}</div>}
              </td>
              <td>{dateHeure(r.statut === 'recue' ? r.recueLe : r.creeLe)}</td>
              {filtres.statut !== 'recue' && peut('moderer') && (
                <td className="actions">
                  <button type="button" className="petit" onClick={() => trancher(r, 'valider')}>
                    Clore le pot
                  </button>
                  <button type="button" className="danger petit" onClick={() => trancher(r, 'rejeter')}>
                    Refuser
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
    </section>
  );
}
