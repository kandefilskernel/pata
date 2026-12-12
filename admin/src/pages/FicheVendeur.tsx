import { useState, type FormEvent } from 'react';
import { api, urlPhoto, type FicheVendeur as Fiche, type NiveauAdmin, type NoteInterne, type Role } from '../api';

const NIVEAUX_TONTINE = { nouveau: 'Nouveau', bronze: 'Bronze', argent: 'Argent', or: 'Or' } as const;
import { Etat, METIERS, Modale, NIVEAUX, Pastille, ROLES, date, dateHeure, nombre, useAction, useDonnees, useSession } from '../commun';

const ETATS: Record<string, string> = { j_en_ai: 'J’en ai', peu: 'Peu', fini: 'Fini' };

/** Fiche d'un vendeur. Son carnet (crédits, caisse) n'y est pas : il est privé. */
export function FicheVendeur({ id, fermer, apresChangement }: { id: string; fermer: () => void; apresChangement: () => void }) {
  const { moi, peut } = useSession();
  const agir = useAction();
  const { donnees: v, chargement, erreur, recharger } = useDonnees<Fiche>(`/admin/vendeurs/${id}`);
  const [role, setRole] = useState<Role | ''>('');
  const [niveau, setNiveau] = useState<NiveauAdmin | ''>('');
  const soi = id === moi.id;
  const [versionNotes, setVersionNotes] = useState(0);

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
              <dt>Métier</dt>
              <dd>{METIERS[v.metier]}</dd>
              <dt>{v.metier === 'vendeur' ? 'Marché' : 'Ville'}</dt>
              <dd>{(v.metier === 'vendeur' ? v.marche : v.ville) ?? '—'}</dd>
              <dt>{v.metier === 'vendeur' ? 'Vend surtout' : 'Spécialité'}</dt>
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
              <dt>Tontines</dt>
              <dd>{v.likelembas}</dd>
              <dt>Score tontine</dt>
              <dd>
                {!v.scoreTontine || v.scoreTontine.niveau === 'nouveau' ? (
                  <Pastille genre="neutre">Nouveau</Pastille>
                ) : (
                  <Pastille genre={v.scoreTontine.score >= 50 ? 'ok' : 'attention'}>
                    {NIVEAUX_TONTINE[v.scoreTontine.niveau]} · {v.scoreTontine.score} / 100
                  </Pastille>
                )}{' '}
                {v.scoreTontine && (
                  <span className="discret">
                    {v.scoreTontine.cotisations} cotisation(s), {v.scoreTontine.enRetard} en retard
                    {v.scoreTontine.rejetes > 0 ? `, ${v.scoreTontine.rejetes} paiement(s) refusé(s)` : ''}
                  </span>
                )}
              </dd>
              <dt>Inscrit le</dt>
              <dd>{date(v.creeLe)}</dd>
            </dl>
          </div>

          <div className="actions-fiche">
            <span>
              {v.suspendu ? (
                <Pastille genre="danger">{v.suspenduJusquA ? `Suspendu jusqu’au ${date(v.suspenduJusquA)}` : 'Suspendu'}</Pastille>
              ) : (
                <Pastille genre="ok">Actif</Pastille>
              )}
              {v.suspendu && v.motifSuspension && <span className="discret"> · {v.motifSuspension}</span>}
            </span>
            <span className="discret">Dernière activité : {v.derniereActivite ? dateHeure(v.derniereActivite) : 'jamais'}</span>
            {v.signalementsOuverts > 0 && (
              <a href="#/signalements">
                <Pastille genre="danger">{v.signalementsOuverts} signalement(s) à traiter</Pastille>
              </a>
            )}
          </div>

          {peut('moderer') && !soi && (v.role !== 'admin' || peut('gerer')) && (
            <Moderation
              suspendu={v.suspendu}
              surSuspendre={(jours, motif) =>
                modifier({ suspendu: true, suspenduJours: jours, motifSuspension: motif }, jours ? `Compte suspendu ${jours} jour(s).` : 'Compte suspendu.')
              }
              surReactiver={() => modifier({ suspendu: false }, 'Compte réactivé.')}
              surAvertir={(message) =>
                agir(async () => {
                  await api(`/admin/vendeurs/${id}/avertissement`, { methode: 'POST', corps: { message } });
                  setVersionNotes((n) => n + 1);
                }, 'Avertissement envoyé.')
              }
            />
          )}

          <NotesInternes id={id} version={versionNotes} peutEcrire={peut('moderer')} />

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
                    {Object.entries(NIVEAUX).filter(([valeur]) => valeur !== 'super' || v?.niveauAdmin === 'super').map(([valeur, libelle]) => (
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

/** Suspendre pour une durée (levée d'elle-même) ou jusqu'à nouvel ordre, avec un motif ; ou avertir d'abord. */
function Moderation({
  suspendu,
  surSuspendre,
  surReactiver,
  surAvertir,
}: {
  suspendu: boolean;
  surSuspendre: (jours: number | null, motif: string | null) => Promise<unknown>;
  surReactiver: () => Promise<unknown>;
  surAvertir: (message: string) => Promise<boolean>;
}) {
  const [jours, setJours] = useState('7');
  const [motif, setMotif] = useState('');
  const [avertissement, setAvertissement] = useState('');

  if (suspendu) {
    return (
      <div className="en-ligne encadre">
        <button type="button" className="secondaire" onClick={() => void surReactiver()}>
          Réactiver le compte
        </button>
      </div>
    );
  }

  const suspendre = (e: FormEvent) => {
    e.preventDefault();
    const duree = jours ? `${jours} jour(s)` : 'jusqu’à nouvel ordre';
    if (!confirm(`Suspendre ce compte ${duree} ? Il ne pourra plus se connecter.`)) return;
    void surSuspendre(jours ? Number(jours) : null, motif.trim() || null);
  };
  const avertir = (e: FormEvent) => {
    e.preventDefault();
    if (!confirm('Envoyer cet avertissement ? La vendeuse le recevra dans ses messages, lu à voix haute.')) return;
    void surAvertir(avertissement.trim()).then((ok) => ok && setAvertissement(''));
  };

  return (
    <div className="deux-colonnes">
      <form className="formulaire encadre" onSubmit={avertir}>
        <strong>Avertir d’abord</strong>
        <label>
          Message à la vendeuse
          <textarea value={avertissement} onChange={(e) => setAvertissement(e.target.value)} required minLength={3} maxLength={500} rows={2} />
        </label>
        <button type="submit" className="secondaire">
          Envoyer l’avertissement
        </button>
      </form>
      <form className="formulaire encadre" onSubmit={suspendre}>
        <strong>Suspendre</strong>
        <label>
          Durée
          <select value={jours} onChange={(e) => setJours(e.target.value)}>
            <option value="1">1 jour</option>
            <option value="7">7 jours</option>
            <option value="30">30 jours</option>
            <option value="">Jusqu’à nouvel ordre</option>
          </select>
        </label>
        <label>
          Motif (pour l’équipe)
          <input value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={300} placeholder="Ex. photos choquantes répétées" />
        </label>
        <button type="submit" className="danger">
          Suspendre le compte
        </button>
      </form>
    </div>
  );
}

/** Notes de l'équipe sur ce vendeur : jamais montrées au vendeur. */
function NotesInternes({ id, version, peutEcrire }: { id: string; version: number; peutEcrire: boolean }) {
  const agir = useAction();
  const { donnees, recharger } = useDonnees<NoteInterne[]>(`/admin/vendeurs/${id}/notes`, { v: version });
  const [texte, setTexte] = useState('');
  const ajouter = (e: FormEvent) => {
    e.preventDefault();
    void agir(async () => {
      await api(`/admin/vendeurs/${id}/notes`, { methode: 'POST', corps: { texte } });
      setTexte('');
      recharger();
    }, 'Note ajoutée.');
  };
  return (
    <>
      <h3>Notes de l’équipe</h3>
      {peutEcrire && (
        <form className="en-ligne" onSubmit={ajouter}>
          <label className="pleine">
            Nouvelle note (jamais montrée au vendeur)
            <input value={texte} onChange={(e) => setTexte(e.target.value)} required maxLength={1000} />
          </label>
          <button type="submit">Ajouter</button>
        </form>
      )}
      <table>
        <tbody>
          {donnees?.length === 0 && (
            <tr>
              <td className="discret">Aucune note.</td>
            </tr>
          )}
          {donnees?.map((n) => (
            <tr key={n.id}>
              <td>{n.texte}</td>
              <td>{n.admin ?? '—'}</td>
              <td>{dateHeure(n.creeLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
