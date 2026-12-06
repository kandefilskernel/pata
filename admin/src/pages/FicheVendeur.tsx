import { useState } from 'react';
import { api, urlPhoto, type FicheVendeur as Fiche, type NiveauAdmin, type Role } from '../api';
import { Etat, Modale, NIVEAUX, Pastille, ROLES, date, dateHeure, nombre, useAction, useDonnees, useSession } from '../commun';

const ETATS: Record<string, string> = { j_en_ai: 'J’en ai', peu: 'Peu', fini: 'Fini' };

/** Fiche d'un vendeur. Son carnet (crédits, caisse) n'y est pas : il est privé. */
export function FicheVendeur({ id, fermer, apresChangement }: { id: string; fermer: () => void; apresChangement: () => void }) {
  const { moi, peut } = useSession();
  const agir = useAction();
  const { donnees: v, chargement, erreur, recharger } = useDonnees<Fiche>(`/admin/vendeurs/${id}`);
  const [role, setRole] = useState<Role | ''>('');
  const [niveau, setNiveau] = useState<NiveauAdmin | ''>('');
  const soi = id === moi.id;

  const modifier = (corps: Record<string, unknown>, succes: string) =>
    agir(async () => {
      await api(`/admin/vendeurs/${id}`, { methode: 'PATCH', corps });
      recharger();
      apresChangement();
    }, succes);

  const roleChoisi = role || v?.role;
  const niveauChoisi = niveau || v?.niveauAdmin || 'lecture';

  return (
    <Modale titre={v?.nom ?? 'Vendeur'} fermer={fermer}>
      <Etat chargement={chargement && !v} erreur={erreur} />
      {v && (
        <div className="fiche">
          <div className="fiche-entete">
            {v.photoEtal && <img src={urlPhoto(v.photoEtal)} alt="Étal" className="vignette grande" />}
            <dl>
              <dt>Téléphone</dt>
              <dd>{v.telephone}</dd>
              <dt>Marché</dt>
              <dd>{v.marche ?? '—'}</dd>
              <dt>Vend surtout</dt>
              <dd>{v.categoriePrincipale ?? '—'}</dd>
              <dt>Emplacement</dt>
              <dd>{v.emplacement ?? '—'}</dd>
              <dt>Langue</dt>
              <dd>{v.langue}</dd>
              <dt>Réseau</dt>
              <dd>{v.reseauActif ? 'Activé' : 'Non'}</dd>
              <dt>Note</dt>
              <dd>
                {v.reputation?.moyenne == null ? '—' : `${nombre(v.reputation.moyenne)} / 5 (${v.reputation.nombreNotes})`}{' '}
                {v.reputation?.vendeurFiable && <Pastille genre="ok">Vendeur fiable</Pastille>}
              </dd>
              <dt>Likelembas</dt>
              <dd>{v.likelembas}</dd>
              <dt>Inscrit le</dt>
              <dd>{date(v.creeLe)}</dd>
            </dl>
          </div>

          <div className="actions-fiche">
            <span>
              {v.suspendu ? <Pastille genre="danger">Suspendu</Pastille> : <Pastille genre="ok">Actif</Pastille>}
            </span>
            {peut('moderer') && !soi && (v.role !== 'admin' || peut('gerer')) && (
              <button
                type="button"
                className={v.suspendu ? 'secondaire' : 'danger'}
                onClick={() => {
                  if (!v.suspendu && !confirm('Suspendre ce compte ? Il ne pourra plus se connecter.')) return;
                  void modifier({ suspendu: !v.suspendu }, v.suspendu ? 'Compte réactivé.' : 'Compte suspendu.');
                }}
              >
                {v.suspendu ? 'Réactiver' : 'Suspendre'}
              </button>
            )}
          </div>

          {peut('gerer') && !soi && (
            <form
              className="en-ligne encadre"
              onSubmit={(e) => {
                e.preventDefault();
                void modifier(
                  roleChoisi === 'admin' ? { role: roleChoisi, niveauAdmin: niveauChoisi } : { role: roleChoisi },
                  'Rôle enregistré.',
                );
              }}
            >
              <label>
                Rôle
                <select value={roleChoisi} onChange={(e) => setRole(e.target.value as Role)}>
                  {Object.entries(ROLES).map(([valeur, libelle]) => (
                    <option key={valeur} value={valeur}>
                      {libelle}
                    </option>
                  ))}
                </select>
              </label>
              {roleChoisi === 'admin' && (
                <label>
                  Niveau dans l’équipe
                  <select value={niveauChoisi} onChange={(e) => setNiveau(e.target.value as NiveauAdmin)}>
                    {Object.entries(NIVEAUX).map(([valeur, libelle]) => (
                      <option key={valeur} value={valeur}>
                        {libelle}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button type="submit">Enregistrer le rôle</button>
            </form>
          )}
          {!peut('gerer') && (
            <p className="discret">
              Rôle : {ROLES[v.role]}
              {v.role === 'admin' && v.niveauAdmin ? ` (${NIVEAUX[v.niveauAdmin]})` : ''}
            </p>
          )}

          <h3>Stock ({v.stock.length})</h3>
          <table>
            <thead>
              <tr>
                <th>Produit</th>
                <th>État</th>
                <th className="nombre">Prix indicatif</th>
                <th>Photo</th>
                <th>Mis à jour</th>
              </tr>
            </thead>
            <tbody>
              {v.stock.length === 0 && (
                <tr>
                  <td colSpan={5} className="discret">Pas de stock.</td>
                </tr>
              )}
              {v.stock.map((s) => (
                <tr key={s.produit}>
                  <td>{s.produit}</td>
                  <td>{ETATS[s.etat] ?? s.etat}</td>
                  <td className="nombre">{nombre(s.prixIndicatif, ' FC')}</td>
                  <td>{s.photo ? <img src={urlPhoto(s.photo)} alt={s.produit} className="vignette" /> : '—'}</td>
                  <td>{dateHeure(s.misAJourLe)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>Dernières demandes</h3>
          <table>
            <tbody>
              {v.demandes.length === 0 && (
                <tr>
                  <td className="discret">Aucune demande.</td>
                </tr>
              )}
              {v.demandes.map((d) => (
                <tr key={d.id}>
                  <td>{d.produit}</td>
                  <td>{d.statut}</td>
                  <td>{dateHeure(d.creeLe)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>Notes reçues</h3>
          <table>
            <tbody>
              {v.notes.length === 0 && (
                <tr>
                  <td className="discret">Aucune note.</td>
                </tr>
              )}
              {v.notes.map((n, i) => (
                <tr key={i} className={n.valeur <= 2 ? 'a-examiner' : undefined}>
                  <td className="nombre">{n.valeur} / 5</td>
                  <td>{n.commentaire ?? ''}</td>
                  <td>{n.auteur ?? '—'}</td>
                  <td>{date(n.creeLe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modale>
  );
}
