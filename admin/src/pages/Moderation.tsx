import { useState, type FormEvent } from 'react';
import { api, urlPhoto, type Annonce, type MotifSignalement, type Page, type SignalementDetail, type SignalementGroupe } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, Modale, Pagination, Pastille, dateHeure, nombre, useAction, useDonnees, useFiltres, useSession } from '../commun';

export const MOTIFS: Record<MotifSignalement, string> = {
  photo_choquante: 'Photo choquante',
  malhonnete: 'Pas honnête',
  autre: 'Autre problème',
};

/** Ce que les vendeuses signalent depuis l'application, regroupé : la même photo n'apparaît qu'une fois. */
export function Signalements() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ statut: 'ouvert', cible: '', motif: '', taille: 25 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<SignalementGroupe>>('/admin/signalements', filtres);
  const [detail, setDetail] = useState<SignalementGroupe | null>(null);

  const traiter = (s: SignalementGroupe, decision: 'rejeter' | 'retenir' | 'retirer_photo') => {
    const questions = {
      rejeter: 'Rien à reprocher : classer ces signalements ?',
      retenir: 'Marquer ces signalements comme traités (vous avez agi, par exemple depuis la fiche) ?',
      retirer_photo: 'Retirer cette photo de l’application, partout où elle sert ?',
    };
    if (!confirm(questions[decision])) return;
    const note = prompt('Note pour le journal (facultatif)')?.trim() || undefined;
    void agir(async () => {
      await api('/admin/signalements/traiter', {
        methode: 'POST',
        corps: s.cible === 'photo' ? { cible: 'photo', photoUrl: s.photoUrl, decision, note } : { cible: 'vendeur', vendeurId: s.vendeurId, decision, note },
      });
      setDetail(null);
      recharger();
    }, 'Signalements traités.');
  };

  return (
    <section>
      <div className="filtres">
        <label>
          État
          <select value={filtres.statut} onChange={(e) => changer({ statut: e.target.value })}>
            <option value="ouvert">À traiter</option>
            <option value="retenu">Retenus</option>
            <option value="rejete">Classés sans suite</option>
          </select>
        </label>
        <label>
          Quoi
          <select value={filtres.cible} onChange={(e) => changer({ cible: e.target.value })}>
            <option value="">Tout</option>
            <option value="photo">Photos</option>
            <option value="vendeur">Vendeurs</option>
          </select>
        </label>
        <label>
          Motif
          <select value={filtres.motif} onChange={(e) => changer({ motif: e.target.value })}>
            <option value="">Tous</option>
            {Object.entries(MOTIFS).map(([valeur, libelle]) => (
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
            <th>Signalé</th>
            <th>Vendeur concerné</th>
            <th className="nombre">Fois</th>
            <th>Motifs</th>
            <th>Dernier</th>
            {filtres.statut === 'ouvert' && peut('moderer') && <th />}
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={6} className="discret">
                {filtres.statut === 'ouvert' ? 'Rien à traiter.' : 'Aucun signalement.'}
              </td>
            </tr>
          )}
          {donnees?.elements.map((s) => (
            <tr key={`${s.cible}-${s.photoUrl ?? s.vendeurId}`} className={s.nombre >= 3 ? 'a-examiner' : undefined}>
              <td>
                {s.cible === 'photo' && s.photoUrl ? (
                  <button type="button" className="image-bouton" onClick={() => setDetail(s)} aria-label="Voir la photo et le détail">
                    <img src={urlPhoto(s.photoUrl)} alt="Photo signalée" className="vignette" />
                  </button>
                ) : (
                  <button type="button" className="lien" onClick={() => setDetail(s)}>
                    Vendeur
                  </button>
                )}
              </td>
              <td>
                {s.vendeurId ? (
                  <button type="button" className="lien" onClick={() => ouvrirVendeur(s.vendeurId!)}>
                    {s.vendeur ?? '—'}
                  </button>
                ) : (
                  '—'
                )}
                {s.suspendu && (
                  <>
                    {' '}
                    <Pastille genre="danger">Suspendu</Pastille>
                  </>
                )}
                <div className="discret">{s.marche ?? ''}</div>
              </td>
              <td className="nombre">{s.nombre}</td>
              <td>
                {s.motifs.map((m) => MOTIFS[m]).join(', ')}
                {s.commentaires?.map((c, i) => (
                  <div key={i} className="discret">
                    « {c} »
                  </div>
                ))}
                {s.decision && <div className="discret">Décision : {s.decision}</div>}
              </td>
              <td>{dateHeure(s.dernierLe)}</td>
              {filtres.statut === 'ouvert' && peut('moderer') && (
                <td className="actions">
                  {s.cible === 'photo' && (
                    <button type="button" className="danger petit" onClick={() => traiter(s, 'retirer_photo')}>
                      Retirer la photo
                    </button>
                  )}
                  <button type="button" className="secondaire petit" onClick={() => traiter(s, 'retenir')}>
                    Traité
                  </button>
                  <button type="button" className="secondaire petit" onClick={() => traiter(s, 'rejeter')}>
                    Sans suite
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
      {detail && <DetailSignalement groupe={detail} fermer={() => setDetail(null)} />}
    </section>
  );
}

function DetailSignalement({ groupe, fermer }: { groupe: SignalementGroupe; fermer: () => void }) {
  const { donnees, chargement, erreur } = useDonnees<SignalementDetail[]>('/admin/signalements/detail', {
    photoUrl: groupe.photoUrl ?? undefined,
    vendeurId: groupe.cible === 'vendeur' ? (groupe.vendeurId ?? undefined) : undefined,
  });
  return (
    <Modale titre={groupe.cible === 'photo' ? 'Photo signalée' : `Vendeur signalé : ${groupe.vendeur ?? ''}`} fermer={fermer}>
      {groupe.photoUrl && <img src={urlPhoto(groupe.photoUrl)} alt="Photo signalée" className="photo-agrandie" />}
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Par</th>
            <th>Motif</th>
            <th>Commentaire</th>
            <th>Le</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.map((d) => (
            <tr key={d.id}>
              <td>{d.auteur ?? '—'}</td>
              <td>{MOTIFS[d.motif]}</td>
              <td>{d.commentaire ?? ''}</td>
              <td>{dateHeure(d.creeLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="discret">Le vendeur signalé ne voit jamais qui l’a signalé.</p>
    </Modale>
  );
}

/** Messages de l'équipe aux vendeuses (push et carte « Message de l'équipe Pata », lue à voix haute). */
export function Annonces() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ genre: '', taille: 25 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<Annonce>>('/admin/annonces', filtres);
  const [marcheId, setMarcheId] = useState('');
  const [message, setMessage] = useState('');

  const envoyer = (e: FormEvent) => {
    e.preventDefault();
    const pour = marcheId ? 'les vendeuses de ce marché' : 'TOUTES les vendeuses de tous les marchés';
    if (!confirm(`Envoyer ce message à ${pour} ?`)) return;
    void agir(async () => {
      await api('/admin/annonces', { methode: 'POST', corps: { message, marcheId: marcheId || null } });
      setMessage('');
      recharger();
    }, 'Annonce en cours d’envoi.');
  };

  return (
    <section>
      {peut('gerer') && (
        <form className="formulaire encadre" onSubmit={envoyer}>
          <ChoixMarche valeur={marcheId} surChange={setMarcheId} tous="Tous les marchés" />
          <label>
            Message (court et simple : il est aussi lu à voix haute dans l’application)
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} required minLength={3} maxLength={500} rows={3} />
          </label>
          <span className="discret">{message.length} / 500</span>
          <button type="submit">Envoyer l’annonce</button>
        </form>
      )}
      <div className="filtres">
        <label>
          Genre
          <select value={filtres.genre} onChange={(e) => changer({ genre: e.target.value })}>
            <option value="">Tous</option>
            <option value="annonce">Annonces</option>
            <option value="avertissement">Avertissements</option>
          </select>
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Le</th>
            <th>Pour</th>
            <th>Message</th>
            <th className="nombre">Reçu par</th>
            <th>Envoyé par</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={5} className="discret">Aucune annonce.</td>
            </tr>
          )}
          {donnees?.elements.map((a) => (
            <tr key={a.id}>
              <td>{dateHeure(a.creeLe)}</td>
              <td>
                {a.genre === 'avertissement' ? (
                  <>
                    <Pastille genre="attention">Avertissement</Pastille>{' '}
                    <button type="button" className="lien" onClick={() => a.vendeurId && ouvrirVendeur(a.vendeurId)}>
                      {a.vendeur ?? '—'}
                    </button>
                  </>
                ) : (
                  (a.marche ?? 'Tous les marchés')
                )}
              </td>
              <td>{a.message}</td>
              <td className="nombre">{a.destinataires === null ? 'en cours…' : nombre(a.destinataires)}</td>
              <td>{a.admin ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
    </section>
  );
}
