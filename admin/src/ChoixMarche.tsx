import { useState } from 'react';
import type { Marche, Page } from './api';
import { useDifferee, useDonnees } from './commun';

/**
 * Choix d'un marché parmi beaucoup : on tape un nom ou une ville, le serveur renvoie les 50 premiers.
 * Le marché choisi reste dans la liste même s'il ne correspond plus à la recherche.
 */
export function ChoixMarche({ valeur, surChange, tous }: { valeur: string; surChange: (id: string) => void; tous: string }) {
  const [recherche, setRecherche] = useState('');
  const q = useDifferee(recherche);
  const { donnees } = useDonnees<Page<Marche>>('/admin/marches', { q, taille: 50 });
  const [choisi, setChoisi] = useState<Marche | null>(null);
  const options = donnees?.elements ?? [];
  const affiches = choisi && valeur === choisi.id && !options.some((m) => m.id === choisi.id) ? [choisi, ...options] : options;

  return (
    <div className="choix-marche">
      <label>
        Marché
        <select
          value={valeur}
          onChange={(e) => {
            setChoisi(affiches.find((m) => m.id === e.target.value) ?? null);
            surChange(e.target.value);
          }}
        >
          <option value="">{tous}</option>
          {affiches.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nom} · {m.ville}
            </option>
          ))}
        </select>
      </label>
      <input
        type="search"
        aria-label="Chercher un marché"
        placeholder="Chercher un marché…"
        value={recherche}
        onChange={(e) => setRecherche(e.target.value)}
      />
    </div>
  );
}
