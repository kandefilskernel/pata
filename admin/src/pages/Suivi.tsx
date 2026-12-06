import { api, type CommandeLigne, type MarcheCompare, type Page } from '../api';
import { ChoixMarche } from '../ChoixMarche';
import { Etat, Pagination, Pastille, Recherche, date, nombre, useAction, useDonnees, useFiltres, useSession } from '../commun';

const COLONNES: [string, string][] = [
  ['vendeurs', 'Vendeurs'],
  ['actifs', 'Actifs (7 j)'],
  ['demandes', 'Demandes'],
  ['satisfaites', '% satisfaites'],
  ['stocksAJour', '% stocks à jour'],
  ['evolution', 'Évolution'],
];

/** Les marchés côte à côte, chiffres agrégés : où Pata prend, où le comité a besoin d'aide. */
export function Comparaison() {
  const { filtres, changer, allerA } = useFiltres({ jours: 30, tri: 'demandes', ville: '', taille: 25 });
  const { donnees, chargement, erreur } = useDonnees<Page<MarcheCompare> & { jours: number }>('/admin/comparaison', filtres);
  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Ville" valeur={filtres.ville} surChange={(ville) => changer({ ville })} />
        <label>
          Période
          <select value={filtres.jours} onChange={(e) => changer({ jours: Number(e.target.value) })}>
            <option value={7}>7 jours</option>
            <option value={30}>30 jours</option>
            <option value={90}>90 jours</option>
          </select>
        </label>
        <label>
          Classer par
          <select value={filtres.tri} onChange={(e) => changer({ tri: e.target.value })}>
            {COLONNES.map(([valeur, libelle]) => (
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
            <th>Marché</th>
            <th>Ville</th>
            <th className="nombre">Vendeurs</th>
            <th className="nombre">Réseau activé</th>
            <th className="nombre">Actifs (7 j)</th>
            <th className="nombre">Demandes</th>
            <th className="nombre">Évolution</th>
            <th className="nombre">% satisfaites</th>
            <th className="nombre">% stocks à jour</th>
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={9} className="discret">Aucun marché.</td>
            </tr>
          )}
          {donnees?.elements.map((m) => {
            const ecart = m.demandes - m.demandesAvant;
            return (
              <tr key={m.id}>
                <td>{m.nom}</td>
                <td>{m.ville}</td>
                <td className="nombre">{nombre(m.vendeurs)}</td>
                <td className="nombre">{nombre(m.reseau)}</td>
                <td className="nombre">
                  {nombre(m.actifs)}
                  {m.vendeurs > 0 && <span className="discret"> ({Math.round((100 * m.actifs) / m.vendeurs)} %)</span>}
                </td>
                <td className="nombre">{nombre(m.demandes)}</td>
                <td className="nombre" title={`${m.demandesAvant} sur la période précédente`}>
                  {ecart === 0 ? '=' : <Pastille genre={ecart > 0 ? 'ok' : 'attention'}>{ecart > 0 ? `+${ecart}` : ecart}</Pastille>}
                </td>
                <td className="nombre">{nombre(m.partSatisfaites, ' %')}</td>
                <td className="nombre">{nombre(m.partStocksAJour, ' %')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
      <p className="discret">
        Évolution : demandes de la période comparées à la période précédente de même durée. Chiffres agrégés seulement.
      </p>
    </section>
  );
}

const STATUTS: Record<CommandeLigne['statut'], [string, 'ok' | 'attention' | 'danger' | 'neutre']> = {
  ouverte: ['Ouverte', 'attention'],
  envoyee: ['Envoyée au grossiste', 'attention'],
  livree: ['Livrée', 'ok'],
  annulee: ['Annulée', 'neutre'],
};

/** Commandes groupées auprès des grossistes (section 5.3) ; l'équipe peut annuler une commande abusive. */
export function Commandes() {
  const { peut, ouvrirVendeur } = useSession();
  const agir = useAction();
  const { filtres, changer, allerA } = useFiltres({ q: '', statut: '', marcheId: '', taille: 25 });
  const { donnees, chargement, erreur, recharger } = useDonnees<Page<CommandeLigne>>('/admin/commandes', filtres);

  const annuler = (c: CommandeLigne) => {
    const motif = prompt(`Annuler la commande de ${c.produit} ? Tous les participants et le grossiste seront prévenus.\nMotif :`)?.trim();
    if (!motif) return;
    void agir(async () => {
      await api(`/admin/commandes/${c.id}/annuler`, { methode: 'POST', corps: { motif } });
      recharger();
    }, 'Commande annulée.');
  };

  return (
    <section>
      <div className="filtres">
        <Recherche libelle="Produit" valeur={filtres.q} surChange={(q) => changer({ q })} />
        <ChoixMarche valeur={filtres.marcheId} surChange={(marcheId) => changer({ marcheId })} tous="Tous les marchés" />
        <label>
          Statut
          <select value={filtres.statut} onChange={(e) => changer({ statut: e.target.value })}>
            <option value="">Tous</option>
            {Object.entries(STATUTS).map(([valeur, [libelle]]) => (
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
            <th>Produit</th>
            <th>Marché</th>
            <th>Lancée par</th>
            <th>Grossiste</th>
            <th className="nombre">Participants</th>
            <th className="nombre">Quantité</th>
            <th className="nombre">Prix</th>
            <th>Date limite</th>
            <th>Statut</th>
            {peut('moderer') && <th />}
          </tr>
        </thead>
        <tbody>
          {donnees?.elements.length === 0 && (
            <tr>
              <td colSpan={10} className="discret">Aucune commande groupée.</td>
            </tr>
          )}
          {donnees?.elements.map((c) => {
            const [libelle, genre] = STATUTS[c.statut];
            return (
              <tr key={c.id}>
                <td>{c.produit}</td>
                <td>{c.marche}</td>
                <td>
                  <button type="button" className="lien" onClick={() => ouvrirVendeur(c.createurId)}>
                    {c.createur ?? '—'}
                  </button>
                </td>
                <td>
                  <button type="button" className="lien" onClick={() => ouvrirVendeur(c.grossisteId)}>
                    {c.grossiste ?? '—'}
                  </button>
                </td>
                <td className="nombre">{c.participants}</td>
                <td className="nombre">
                  {nombre(c.quantite)}
                  {c.unite ? ` ${c.unite}` : ''}
                </td>
                <td className="nombre">{nombre(c.prixUnitaire, ' FC')}</td>
                <td>{date(c.dateLimite)}</td>
                <td>
                  <Pastille genre={genre}>{libelle}</Pastille>
                </td>
                {peut('moderer') && (
                  <td className="actions">
                    {(c.statut === 'ouverte' || c.statut === 'envoyee') && (
                      <button type="button" className="danger petit" onClick={() => annuler(c)}>
                        Annuler
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <Pagination page={donnees} allerA={allerA} />
    </section>
  );
}
