import { api, type Page, type VendeurLigne } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, METIERS, Pagination, Pastille, ROLES, Recherche, date, nombre, useAction, useDonnees, useFiltres, useSession } from '../commun';

/** Vendeurs : recherche page par page, filtres, suspension (section 11) ; la fiche s'ouvre au clic. */
export function Vendeurs() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({
    q: '',
    marcheId: '',
    role: '',
    metier: '',
    suspendu: '',
    aExaminer: false,
    etat: '',
    joursInactif: 14,
    tri: 'mauvaisesNotes',
    taille: 25,
  });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<VendeurLigne>>('/admin/vendeurs', filtres);

  const basculer = (v: VendeurLigne) => {
    if (!v.suspendu && !confirm(`Suspendre le compte de ${v.nom ?? v.telephone} ? Il ne pourra plus se connecter.`)) return;
    void agir(async () => {
      await api(`/admin/vendeurs/${v.id}`, { methode: 'PATCH', corps: { suspendu: !v.suspendu } });
      recharger();
    }, v.suspendu ? 'Compte réactivé.' : 'Compte suspendu.');
  };

  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Nom ou téléphone" valeur={filtres.q} surChange={(q) => changer({ q })} />
        <ChoixMarche valeur={filtres.marcheId} surChange={(marcheId) => changer({ marcheId })} tous="Tous les marchés" />
        <label>
          Rôle
          <select value={filtres.role} onChange={(e) => changer({ role: e.target.value })}>
            <option value="">Tous</option>
            {Object.entries(ROLES).map(([valeur, libelle]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </select>
        </label>
        <label>
          Métier
          <select value={filtres.metier} onChange={(e) => changer({ metier: e.target.value })}>
            <option value="">Tous</option>
            {Object.entries(METIERS).map(([valeur, libelle]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compte
          <select value={filtres.suspendu} onChange={(e) => changer({ suspendu: e.target.value })}>
            <option value="">Tous</option>
            <option value="false">Actifs</option>
            <option value="true">Suspendus</option>
          </select>
        </label>
        <label>
          À aider
          <select
            value={filtres.etat}
            onChange={(e) => changer({ etat: e.target.value, ...(e.target.value === 'inactif' ? { tri: 'inactifs' } : {}) })}
          >
            <option value="">Tous</option>
            <option value="incomplet">Inscription à finir</option>
            <option value="inactif">Inactives</option>
          </select>
        </label>
        {filtres.etat === 'inactif' && (
          <label>
            Sans rien faire depuis
            <select value={filtres.joursInactif} onChange={(e) => changer({ joursInactif: Number(e.target.value) })}>
              <option value={7}>7 jours</option>
              <option value={14}>14 jours</option>
              <option value={30}>30 jours</option>
              <option value={90}>90 jours</option>
            </select>
          </label>
        )}
        <label>
          Tri
          <select value={filtres.tri} onChange={(e) => changer({ tri: e.target.value })}>
            <option value="mauvaisesNotes">Mauvaises notes d’abord</option>
            <option value="nom">Nom</option>
            <option value="recents">Inscrits récemment</option>
            <option value="inactifs">Inactifs depuis le plus longtemps</option>
          </select>
        </label>
        <label className="case">
          <input type="checkbox" checked={filtres.aExaminer} onChange={(e) => changer({ aExaminer: e.target.checked })} />
          Mauvaises notes répétées
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Vendeur</th>
            <th>Marché ou ville</th>
            <th>Métier</th>
            <th>Rôle</th>
            <th className="nombre">Note</th>
            <th className="nombre">Notes 1–2</th>
            <th>Inscrit le</th>
            <th>Dernière activité</th>
            <th>Compte</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={9} className="discret">Aucun vendeur trouvé.</td>
            </tr>
          )}
          {donnees?.elements.map((v) => (
            <tr key={v.id} className={v.aExaminer ? 'a-examiner' : undefined}>
              <td>
                <div className="identite">
                  <span className={`pion ton-${(v.nom ?? '?').length % 5}`} aria-hidden="true">
                    {(v.nom ?? '?').trim().charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <button type="button" className="lien" onClick={() => ouvrirVendeur(v.id)}>
                      {v.nom ?? '(inscription pas finie)'}
                    </button>
                    <div className="discret">
                      <a href={`tel:${v.telephone}`}>{v.telephone}</a>
                    </div>
                  </div>
                </div>
              </td>
              <td>{v.marche ?? v.ville ?? '—'}</td>
              <td>{METIERS[v.metier]}</td>
              <td>{ROLES[v.role]}</td>
              <td className="nombre">{v.moyenne === null ? '—' : `${nombre(v.moyenne)} (${v.nombreNotes})`}</td>
              <td className="nombre">{v.aExaminer ? <Pastille genre="danger">{v.mauvaisesNotes}</Pastille> : v.mauvaisesNotes}</td>
              <td>{date(v.creeLe)}</td>
              <td>{v.derniereActivite ? date(v.derniereActivite) : <span className="discret">jamais</span>}</td>
              <td>
                {v.suspendu ? (
                  <Pastille genre="danger">{v.suspenduJusquA ? `Suspendu → ${date(v.suspenduJusquA)}` : 'Suspendu'}</Pastille>
                ) : (
                  <Pastille genre="ok">Actif</Pastille>
                )}{' '}
                {peut('moderer') && (v.role !== 'admin' || peut('gerer')) && (
                  <button type="button" className={v.suspendu ? 'secondaire petit' : 'danger petit'} onClick={() => basculer(v)}>
                    {v.suspendu ? 'Réactiver' : 'Suspendre'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
    </section>
  );
}
