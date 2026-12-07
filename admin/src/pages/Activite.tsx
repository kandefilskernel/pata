import { useState } from 'react';
import { api, urlPhoto, type DemandeLigne, type EntreeJournal, type LikelembaDetail, type LikelembaLigne, type Page, type Photo } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, Modale, Pagination, Pastille, Recherche, date, dateHeure, nombre, useAction, useDonnees, useFiltres, useSession } from '../commun';

const STATUTS_DEMANDE: Record<string, [string, 'ok' | 'attention' | 'neutre']> = {
  ouverte: ['Ouverte', 'attention'],
  satisfaite: ['Satisfaite', 'ok'],
  expiree: ['Expirée', 'neutre'],
};

export function Demandes() {
  const { ouvrirVendeur } = useSession();
  const { filtres, changer, allerA } = useFiltres({ q: '', statut: '', marcheId: '', avecPhoto: false, taille: 25 });
  const { donnees, chargement, erreur } = useDonnees<Page<DemandeLigne>>('/admin/demandes', filtres);
  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Produit" valeur={filtres.q} surChange={(q) => changer({ q })} />
        <ChoixMarche valeur={filtres.marcheId} surChange={(marcheId) => changer({ marcheId })} tous="Tous les marchés" />
        <label>
          Statut
          <select value={filtres.statut} onChange={(e) => changer({ statut: e.target.value })}>
            <option value="">Tous</option>
            {Object.entries(STATUTS_DEMANDE).map(([valeur, [libelle]]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </select>
        </label>
        <label className="case">
          <input type="checkbox" checked={filtres.avecPhoto} onChange={(e) => changer({ avecPhoto: e.target.checked })} />
          Avec photo
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Produit</th>
            <th>Photo</th>
            <th>Vendeuse</th>
            <th>Marché</th>
            <th>Statut</th>
            <th className="nombre">« J’en ai »</th>
            <th>Le</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={7} className="discret">Aucune demande.</td>
            </tr>
          )}
          {donnees?.elements.map((d) => {
            const [libelle, genre] = STATUTS_DEMANDE[d.statut];
            return (
              <tr key={d.id}>
                <td>{d.produit}</td>
                <td>{d.photo ? <img src={urlPhoto(d.photo)} alt={d.produit} className="vignette" /> : '—'}</td>
                <td>
                  <button type="button" className="lien" onClick={() => ouvrirVendeur(d.vendeurId)}>
                    {d.vendeur ?? '—'}
                  </button>
                </td>
                <td>{d.marche ?? '—'}</td>
                <td>
                  <Pastille genre={genre}>{libelle}</Pastille>
                </td>
                <td className="nombre">{d.reponsesOui}</td>
                <td>{dateHeure(d.creeLe)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
    </section>
  );
}

const TYPES_PHOTO: Record<Photo['type'], string> = { stock: 'Article en stock', demande: 'Article demandé', etal: 'Étal' };

/** Modération des photos envoyées par les vendeuses, les plus récentes d'abord. */
export function Photos() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ type: '', marcheId: '', taille: 24 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<Photo>>('/admin/photos', filtres);
  const [agrandie, setAgrandie] = useState<Photo | null>(null);

  const retirer = (p: Photo) => {
    if (!confirm('Retirer cette photo ? Elle disparaîtra de l’application.')) return;
    void agir(async () => {
      await api(`/admin/photos/${p.type}/${p.id}`, { methode: 'DELETE' });
      setAgrandie(null);
      recharger();
    }, 'Photo retirée.');
  };

  return (
    <section>
      <div className="filtres">
        <label>
          Type
          <select value={filtres.type} onChange={(e) => changer({ type: e.target.value })}>
            <option value="">Toutes</option>
            {Object.entries(TYPES_PHOTO).map(([valeur, libelle]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </select>
        </label>
        <ChoixMarche valeur={filtres.marcheId} surChange={(marcheId) => changer({ marcheId })} tous="Tous les marchés" />
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      {donnees?.elements.length === 0 && <p className="discret">Aucune photo.</p>}
      <div className="galerie">
        {donnees?.elements.map((p) => (
          <figure key={`${p.type}-${p.id}`}>
            <button type="button" className="image" onClick={() => setAgrandie(p)} aria-label="Agrandir">
              <img src={urlPhoto(p.url)} alt={p.produit ?? 'Étal'} loading="lazy" />
            </button>
            <figcaption>
              <strong>{p.produit ?? TYPES_PHOTO[p.type]}</strong>
              <button type="button" className="lien" onClick={() => ouvrirVendeur(p.vendeurId)}>
                {p.vendeur ?? '—'}
              </button>
              <span className="discret">
                {TYPES_PHOTO[p.type]} · {date(p.date)}
              </span>
              {peut('moderer') && (
                <button type="button" className="danger petit" onClick={() => retirer(p)}>
                  Retirer
                </button>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
      <Pagination page={donnees} allerA={allerA} />
      {agrandie && (
        <Modale titre={agrandie.produit ?? TYPES_PHOTO[agrandie.type]} fermer={() => setAgrandie(null)}>
          <img src={urlPhoto(agrandie.url)} alt={agrandie.produit ?? 'Étal'} className="photo-agrandie" />
          {peut('moderer') && (
            <button type="button" className="danger" onClick={() => retirer(agrandie)}>
              Retirer cette photo
            </button>
          )}
        </Modale>
      )}
    </section>
  );
}

const FREQUENCES: Record<string, string> = { jour: 'chaque jour', semaine: 'chaque semaine', mois: 'chaque mois' };
const STATUTS_PAIEMENT: Record<string, [string, 'ok' | 'attention' | 'danger' | 'neutre']> = {
  declare: ['Déclaré', 'attention'],
  valide: ['Validé', 'ok'],
  conteste: ['Contesté', 'danger'],
  rejete: ['Rejeté', 'neutre'],
};

/** Likelembas, en lecture seule : Pata note les cotisations, il ne garde pas l'argent et ne tranche pas les litiges. */
export function Likelembas() {
  const { filtres, changer, allerA } = useFiltres({ q: '', marcheId: '', aLitige: false, taille: 25 });
  const { donnees, chargement, erreur } = useDonnees<Page<LikelembaLigne>>('/admin/likelembas', filtres);
  const [ouverte, setOuverte] = useState<string | null>(null);
  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Groupe ou organisatrice" valeur={filtres.q} surChange={(q) => changer({ q })} />
        <ChoixMarche valeur={filtres.marcheId} surChange={(marcheId) => changer({ marcheId })} tous="Tous les marchés" />
        <label className="case">
          <input type="checkbox" checked={filtres.aLitige} onChange={(e) => changer({ aLitige: e.target.checked })} />
          Avec paiements contestés
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Groupe</th>
            <th>Organisatrice</th>
            <th className="nombre">Membres</th>
            <th className="nombre">Cotisation</th>
            <th>Rythme</th>
            <th>Début</th>
            <th>Litiges</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={7} className="discret">Aucune likelemba.</td>
            </tr>
          )}
          {donnees?.elements.map((l) => (
            <tr key={l.id} className={l.litiges > 0 ? 'a-examiner' : undefined}>
              <td>
                <button type="button" className="lien" onClick={() => setOuverte(l.id)}>
                  {l.nom}
                </button>
              </td>
              <td>{l.organisatrice ?? '—'}</td>
              <td className="nombre">{l.membres}</td>
              <td className="nombre">
                {nombre(l.montant)} {l.devise}
              </td>
              <td>{FREQUENCES[l.frequence]}</td>
              <td>{date(l.debut)}</td>
              <td>{l.litiges > 0 ? <Pastille genre="danger">{l.litiges} contesté(s)</Pastille> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
      {ouverte && <DetailLikelemba id={ouverte} fermer={() => setOuverte(null)} />}
    </section>
  );
}

const PARTS: Record<number, string> = { 1: 'Demi-part (tour partagé)', 2: 'Une part', 4: 'Deux parts' };

/** Cycle, tirage au sort, amende et caisse sociale, en une ligne. */
function optionsLikelemba(l: LikelembaDetail) {
  return [
    `Cycle ${l.cycle}`,
    l.ordreTire ? 'ordre tiré au sort' : 'ordre choisi par l’organisatrice',
    l.amendeParJour ? `amende ${nombre(l.amendeParJour)} ${l.devise} par jour de retard` : 'sans amende',
    l.caisseSociale ? `caisse sociale ${nombre(l.caisseSociale)} ${l.devise} par tour` : 'sans caisse sociale',
  ].join(' · ');
}

function DetailLikelemba({ id, fermer }: { id: string; fermer: () => void }) {
  const { donnees: l, chargement, erreur } = useDonnees<LikelembaDetail>(`/admin/likelembas/${id}`);
  const { ouvrirVendeur } = useSession();
  return (
    <Modale titre={l?.nom ?? 'Likelemba'} fermer={fermer}>
      <Etat chargement={chargement && !l} erreur={erreur} />
      {l && (
        <div className="fiche">
          <p>
            Organisée par <strong>{l.organisatrice ?? '—'}</strong> · {nombre(l.montant)} {l.devise} {FREQUENCES[l.frequence]} · depuis le{' '}
            {date(l.debut)}
          </p>
          <p className="discret">{optionsLikelemba(l)}</p>
          {l.regles && <blockquote>{l.regles}</blockquote>}
          <h3>Membres ({l.membres.length})</h3>
          <table>
            <thead>
              <tr>
                <th className="nombre">Tour</th>
                <th>Membre</th>
                <th>Part</th>
                <th>Téléphone</th>
                <th>Règles acceptées</th>
              </tr>
            </thead>
            <tbody>
              {l.membres.map((m) => (
                <tr key={m.vendeurId}>
                  <td className="nombre">{(m.tours.length > 0 ? m.tours : [m.ordre]).join(' et ')}</td>
                  <td>
                    <button type="button" className="lien" onClick={() => ouvrirVendeur(m.vendeurId)}>
                      {m.nom ?? '—'}
                    </button>
                  </td>
                  <td>{PARTS[m.demiParts] ?? '—'}</td>
                  <td>{m.telephone}</td>
                  <td>{m.reglesAcceptees ? 'Oui' : 'Non'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Paiements</h3>
          <table>
            <thead>
              <tr>
                <th className="nombre">Tour</th>
                <th>De</th>
                <th>À</th>
                <th className="nombre">Montant</th>
                <th>Mode</th>
                <th>Statut</th>
                <th>Le</th>
              </tr>
            </thead>
            <tbody>
              {l.paiements.length === 0 && (
                <tr>
                  <td colSpan={7} className="discret">Aucun paiement déclaré.</td>
                </tr>
              )}
              {l.paiements.map((p) => {
                const [libelle, genre] = STATUTS_PAIEMENT[p.statut];
                return (
                  <tr key={p.id} className={p.statut === 'conteste' ? 'a-examiner' : undefined}>
                    <td className="nombre">{p.tour}</td>
                    <td>{p.payeur ?? '—'}</td>
                    <td>{p.receveur ?? '—'}</td>
                    <td className="nombre">
                      {nombre(p.montant)} {p.devise}
                    </td>
                    <td>{p.mode === 'mobile_money' ? `Mobile Money${p.operateur ? ` (${p.operateur})` : ''}` : 'Espèces'}</td>
                    <td>
                      <Pastille genre={genre}>{libelle}</Pastille>
                      {p.codeEchoue && <span className="discret"> code faux</span>}
                      {p.motifLitige && <div className="discret">{p.motifLitige}</div>}
                    </td>
                    <td>{dateHeure(p.creeLe)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modale>
  );
}

const ACTIONS: Record<string, string> = {
  'vendeur.suspendre': 'Compte suspendu',
  'vendeur.reactiver': 'Compte réactivé',
  'vendeur.role': 'Rôle changé',
  'marche.creer': 'Marché créé',
  'marche.modifier': 'Marché modifié',
  'marche.supprimer': 'Marché retiré',
  'categorie.creer': 'Catégorie ajoutée',
  'categorie.renommer': 'Catégorie renommée',
  'categorie.supprimer': 'Catégorie retirée',
  'produit.modifier': 'Produit modifié',
  'produit.fusionner': 'Produits fusionnés',
  'produit.supprimer': 'Produit retiré',
  'photo.retirer': 'Photo retirée',
  'vendeur.avertir': 'Avertissement envoyé',
  'annonce.envoyer': 'Annonce envoyée',
  'signalement.traiter': 'Signalement traité',
  'commande.annuler': 'Commande groupée annulée',
};

/** Journal de l'administration : qui a fait quoi, et quand. */
export function Journal() {
  const { filtres, changer, allerA } = useFiltres({ action: '', taille: 50 });
  const { donnees, chargement, erreur } = useDonnees<Page<EntreeJournal>>('/admin/journal', filtres);
  return (
    <section>
      <div className="filtres">
        <label>
          Action
          <select value={filtres.action} onChange={(e) => changer({ action: e.target.value })}>
            <option value="">Toutes</option>
            <option value="vendeur.">Vendeurs</option>
            <option value="marche.">Marchés</option>
            <option value="categorie.">Catégories</option>
            <option value="produit.">Catalogue</option>
            <option value="photo.">Photos</option>
            <option value="annonce.">Annonces</option>
            <option value="signalement.">Signalements</option>
            <option value="commande.">Commandes groupées</option>
          </select>
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Quand</th>
            <th>Qui</th>
            <th>Quoi</th>
            <th>Détails</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={4} className="discret">Rien pour le moment.</td>
            </tr>
          )}
          {donnees?.elements.map((e) => (
            <tr key={e.id}>
              <td>{dateHeure(e.creeLe)}</td>
              <td>{e.admin ?? '—'}</td>
              <td>{ACTIONS[e.action] ?? e.action}</td>
              <td>
                <code className="details">{resume(e.details)}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
    </section>
  );
}

function resume(details: Record<string, unknown> | null): string {
  if (!details) return '';
  return Object.entries(details)
    .map(([cle, valeur]) => `${cle} : ${typeof valeur === 'object' && valeur !== null ? JSON.stringify(valeur) : String(valeur)}`)
    .join(' · ');
}
