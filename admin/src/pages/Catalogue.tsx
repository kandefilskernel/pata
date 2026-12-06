import { useState, type FormEvent } from 'react';
import { api, type Categorie, type Page, type Produit } from '../api';
import { Etat, Modale, Pagination, Recherche, useAction, useDifferee, useDonnees, useFiltres, useSession } from '../commun';

/**
 * Catalogue commun des produits : les vendeuses en ajoutent elles-mêmes, l'équipe corrige les noms,
 * range dans les catégories et fusionne les doublons (« Tomate » et « Tomates »).
 */
export function Catalogue() {
  const { peut } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ q: '', categorie: '', sansCategorie: false, taille: 25 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<Produit>>('/admin/produits', filtres);
  const { donnees: categories } = useDonnees<Categorie[]>('/categories');
  const [edite, setEdite] = useState<Produit | null>(null);
  const [aFusionner, setAFusionner] = useState<Produit | null>(null);

  const enregistrer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void agir(async () => {
      await api(`/admin/produits/${edite!.id}`, {
        methode: 'PATCH',
        corps: { nom: f.get('nom'), categorie: f.get('categorie') || null, unite: f.get('unite') || null },
      });
      setEdite(null);
      recharger();
    }, 'Produit enregistré.');
  };

  const retirer = (p: Produit) => {
    if (!confirm(`Retirer « ${p.nom} » du catalogue ?`)) return;
    void agir(async () => {
      await api(`/admin/produits/${p.id}`, { methode: 'DELETE' });
      recharger();
    }, 'Produit retiré.');
  };

  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Produit" valeur={filtres.q} surChange={(q) => changer({ q })} />
        <label>
          Catégorie
          <select value={filtres.categorie} onChange={(e) => changer({ categorie: e.target.value, sansCategorie: false })}>
            <option value="">Toutes</option>
            {categories?.map((c) => (
              <option key={c.id} value={c.nom}>
                {c.nom}
              </option>
            ))}
          </select>
        </label>
        <label className="case">
          <input
            type="checkbox"
            checked={filtres.sansCategorie}
            onChange={(e) => changer({ sansCategorie: e.target.checked, categorie: '' })}
          />
          Sans catégorie
        </label>
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Produit</th>
            <th>Catégorie</th>
            <th>Unité</th>
            <th className="nombre">En stock chez</th>
            <th className="nombre">Demandes</th>
            {peut('gerer') && <th />}
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={6} className="discret">Aucun produit.</td>
            </tr>
          )}
          {donnees?.elements.map((p) => (
            <tr key={p.id}>
              <td>{p.nom}</td>
              <td>{p.categorie ?? <span className="discret">—</span>}</td>
              <td>{p.unite ?? ''}</td>
              <td className="nombre">{p.stocks}</td>
              <td className="nombre">{p.demandes}</td>
              {peut('gerer') && (
                <td className="actions">
                  <button type="button" className="secondaire petit" onClick={() => setEdite(p)}>
                    Modifier
                  </button>
                  <button type="button" className="secondaire petit" onClick={() => setAFusionner(p)}>
                    Fusionner…
                  </button>
                  {p.stocks === 0 && p.demandes === 0 && (
                    <button type="button" className="danger petit" onClick={() => retirer(p)}>
                      Retirer
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />

      {edite && (
        <Modale titre={`Modifier ${edite.nom}`} fermer={() => setEdite(null)}>
          <form className="formulaire" onSubmit={enregistrer}>
            <label>
              Nom
              <input name="nom" required maxLength={80} defaultValue={edite.nom} autoFocus />
            </label>
            <label>
              Catégorie
              <input name="categorie" maxLength={60} defaultValue={edite.categorie ?? ''} list="categories-connues" />
              <datalist id="categories-connues">
                {categories?.map((c) => <option key={c.id} value={c.nom} />)}
              </datalist>
            </label>
            <label>
              Unité
              <input name="unite" maxLength={20} placeholder="sac, kg, tas…" defaultValue={edite.unite ?? ''} />
            </label>
            <button type="submit">Enregistrer</button>
          </form>
        </Modale>
      )}

      {aFusionner && (
        <Fusion
          source={aFusionner}
          fermer={() => setAFusionner(null)}
          apres={() => {
            setAFusionner(null);
            recharger();
          }}
        />
      )}
    </section>
  );
}

function Fusion({ source, fermer, apres }: { source: Produit; fermer: () => void; apres: () => void }) {
  const agir = useAction();
  const [recherche, setRecherche] = useState('');
  const q = useDifferee(recherche);
  const { donnees } = useDonnees<Page<Produit>>(q ? '/admin/produits' : null, { q, taille: 10 });
  const candidats = donnees?.elements.filter((p) => p.id !== source.id) ?? [];

  const fusionner = (cible: Produit) => {
    if (!confirm(`Fusionner « ${source.nom} » dans « ${cible.nom} » ? « ${source.nom} » disparaîtra du catalogue.`)) return;
    void agir(async () => {
      await api(`/admin/produits/${source.id}/fusionner`, { methode: 'POST', corps: { versId: cible.id } });
      apres();
    }, 'Produits fusionnés.');
  };

  return (
    <Modale titre={`Fusionner « ${source.nom} »`} fermer={fermer}>
      <p>
        Stocks, demandes et commandes de « {source.nom} » passeront sur le produit choisi. Une vendeuse qui avait les deux garde
        son stock du produit choisi.
      </p>
      <label className="pleine">
        Garder le produit
        <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Chercher…" autoFocus />
      </label>
      <ul className="choix">
        {candidats.map((p) => (
          <li key={p.id}>
            <button type="button" className="secondaire" onClick={() => fusionner(p)}>
              {p.nom} <span className="discret">({p.stocks} stocks, {p.demandes} demandes)</span>
            </button>
          </li>
        ))}
        {q && donnees && candidats.length === 0 && <li className="discret">Aucun autre produit trouvé.</li>}
      </ul>
    </Modale>
  );
}

/** Catégories proposées à l'inscription (« Ce que je vends »). */
export function Categories() {
  const agir = useAction();
  const { donnees, chargement, erreur, recharger } = useDonnees<Categorie[]>('/categories');

  const ajouter = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formulaire = e.currentTarget;
    const nom = new FormData(formulaire).get('nom');
    void agir(async () => {
      await api('/admin/categories', { methode: 'POST', corps: { nom } });
      formulaire.reset();
      recharger();
    }, 'Catégorie ajoutée.');
  };

  const renommer = (c: Categorie) => {
    const nom = prompt('Nouveau nom', c.nom)?.trim();
    if (!nom || nom === c.nom) return;
    void agir(async () => {
      await api(`/admin/categories/${c.id}`, { methode: 'PATCH', corps: { nom } });
      recharger();
    }, 'Catégorie renommée.');
  };

  const retirer = (c: Categorie) => {
    if (!confirm(`Retirer la catégorie « ${c.nom} » ?`)) return;
    void agir(async () => {
      await api(`/admin/categories/${c.id}`, { methode: 'DELETE' });
      recharger();
    }, 'Catégorie retirée.');
  };

  return (
    <section>
      <p className="discret">Proposées aux vendeuses à l’inscription et dans leur profil.</p>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <ul className="etiquettes">
        {donnees?.map((c) => (
          <li key={c.id}>
            {c.nom}
            <button type="button" className="secondaire petit" onClick={() => renommer(c)} aria-label={`Renommer ${c.nom}`}>
              ✎
            </button>
            <button type="button" className="danger petit" onClick={() => retirer(c)} aria-label={`Retirer ${c.nom}`}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <form className="en-ligne" onSubmit={ajouter}>
        <label>
          Nouvelle catégorie
          <input name="nom" required maxLength={60} />
        </label>
        <button type="submit">Ajouter</button>
      </form>
    </section>
  );
}
