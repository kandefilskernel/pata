import { useState, type FormEvent } from 'react';
import { api, type Marche, type Page } from '../api';
import { Etat, Modale, Pagination, Recherche, useAction, useDonnees, useFiltres, useSession } from '../commun';

/** Marchés et villes (extension, section 12 phase 3). */
export function Marches() {
  const { peut } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ q: '', taille: 25 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<Marche>>('/admin/marches', filtres);
  const [edite, setEdite] = useState<Marche | 'nouveau' | null>(null);

  const enregistrer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const corps = { nom: f.get('nom'), ville: f.get('ville'), zone: f.get('zone') || null };
    void agir(async () => {
      if (edite === 'nouveau') await api('/admin/marches', { methode: 'POST', corps });
      else if (edite) await api(`/admin/marches/${edite.id}`, { methode: 'PATCH', corps });
      setEdite(null);
      recharger();
    }, 'Marché enregistré.');
  };

  const retirer = (m: Marche) => {
    if (!confirm(`Retirer le marché ${m.nom} ?`)) return;
    void agir(async () => {
      await api(`/admin/marches/${m.id}`, { methode: 'DELETE' });
      recharger();
    }, 'Marché retiré.');
  };

  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Nom, ville ou zone" valeur={filtres.q} surChange={(q) => changer({ q })} />
        {peut('gerer') && (
          <button type="button" onClick={() => setEdite('nouveau')}>
            + Ajouter un marché
          </button>
        )}
      </div>
      <Etat chargement={chargement && !donnees} erreur={erreur} />
      <table>
        <thead>
          <tr>
            <th>Marché</th>
            <th>Ville</th>
            <th>Zone</th>
            <th className="nombre">Vendeurs</th>
            {peut('gerer') && <th />}
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={5} className="discret">Aucun marché.</td>
            </tr>
          )}
          {donnees?.elements.map((m) => (
            <tr key={m.id}>
              <td>{m.nom}</td>
              <td>{m.ville}</td>
              <td>{m.zone ?? ''}</td>
              <td className="nombre">{m.vendeurs}</td>
              {peut('gerer') && (
                <td className="actions">
                  <button type="button" className="secondaire petit" onClick={() => setEdite(m)}>
                    Modifier
                  </button>
                  {m.vendeurs === 0 && (
                    <button type="button" className="danger petit" onClick={() => retirer(m)}>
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
        <Modale titre={edite === 'nouveau' ? 'Nouveau marché' : `Modifier ${edite.nom}`} fermer={() => setEdite(null)}>
          <form className="formulaire" onSubmit={enregistrer}>
            <label>
              Nom
              <input name="nom" required maxLength={80} defaultValue={edite === 'nouveau' ? '' : edite.nom} autoFocus />
            </label>
            <label>
              Ville
              <input name="ville" required maxLength={60} defaultValue={edite === 'nouveau' ? '' : edite.ville} />
            </label>
            <label>
              Zone
              <input name="zone" maxLength={60} placeholder="Quartier ou commune" defaultValue={edite === 'nouveau' ? '' : (edite.zone ?? '')} />
            </label>
            <button type="submit">Enregistrer</button>
          </form>
        </Modale>
      )}
    </section>
  );
}
