import { api, type Page, type VendeurLigne } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, Pagination, Pastille, ROLES, Recherche, date, nombre, useAction, useDonnees, useFiltres, useSession } from '../commun';

/** Vendeurs : recherche page par page, filtres, suspension (section 11) ; la fiche s'ouvre au clic. */
export function Vendeurs() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({
    q: '',
    marcheId: '',
    role: '',
    suspendu: '',
    aExaminer: false,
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
          Compte
          <select value={filtres.suspendu} onChange={(e) => changer({ suspendu: e.target.value })}>
            <option value="">Tous</option>
            <option value="false">Actifs</option>
            <option value="true">Suspendus</option>
          </select>
        </label>
        <label>
          Tri
          <select value={filtres.tri} onChange={(e) => changer({ tri: e.target.value })}>
            <option value="mauvaisesNotes">Mauvaises notes d’abord</option>
            <option value="nom">Nom</option>
            <option value="recents">Inscrits récemment</option>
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
            <th>Marché</th>
            <th>Rôle</th>
            <th className="nombre">Note</th>
            <th className="nombre">Notes 1–2</th>
            <th>Inscrit le</th>
            <th>Compte</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={7} className="discret">Aucun vendeur trouvé.</td>
            </tr>
          )}
          {donnees?.elements.map((v) => (
            <tr key={v.id} className={v.aExaminer ? 'a-examiner' : undefined}>
              <td>
                <button type="button" className="lien" onClick={() => ouvrirVendeur(v.id)}>
                  {v.nom ?? '(inscription pas finie)'}
                </button>
                <div className="discret">{v.telephone}</div>
              </td>
              <td>{v.marche ?? '—'}</td>
              <td>{ROLES[v.role]}</td>
              <td className="nombre">{v.moyenne === null ? '—' : `${nombre(v.moyenne)} (${v.nombreNotes})`}</td>
              <td className="nombre">{v.aExaminer ? <Pastille genre="danger">{v.mauvaisesNotes}</Pastille> : v.mauvaisesNotes}</td>
              <td>{date(v.creeLe)}</td>
              <td>
                {v.suspendu ? <Pastille genre="danger">Suspendu</Pastille> : <Pastille genre="ok">Actif</Pastille>}{' '}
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
