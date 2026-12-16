import { amendeDeRetard, cotisationDe, partsDesTours, progressionObjectif, tirerOrdre } from './likelemba-regles.js';

describe('tirerOrdre', () => {
  it('garde tous les membres, une seule fois chacun', () => {
    const membres = ['a', 'b', 'c', 'd', 'e'];
    const ordre = tirerOrdre(membres);
    expect([...ordre].sort()).toEqual(membres);
    expect(membres).toEqual(['a', 'b', 'c', 'd', 'e']); // la liste donnée n'est pas modifiée
  });

  it('change vraiment l’ordre d’un tirage à l’autre', () => {
    const membres = Array.from({ length: 8 }, (_, i) => i);
    const tirages = new Set(Array.from({ length: 20 }, () => tirerOrdre(membres).join(',')));
    expect(tirages.size).toBeGreaterThan(1);
  });
});

describe('amendeDeRetard', () => {
  // Likelemba de la semaine, à partir du lundi 7 décembre 2026 : tours les 7, 14, 21 décembre.
  const base = { debut: '2026-12-07', frequence: 'semaine' as const, parJour: 1000 };

  it('rien à payer quand on cotise le jour du tour', () => {
    expect(
      amendeDeRetard({
        ...base,
        tourEnCours: 2,
        sesTours: [3],
        aujourdhui: '2026-12-15',
        cotisations: [
          { tour: 1, jour: '2026-12-07' },
          { tour: 2, jour: '2026-12-14' },
        ],
      }),
    ).toEqual({ jours: 0, montant: 0 });
  });

  it('compte les jours entre le jour du tour et le paiement', () => {
    expect(
      amendeDeRetard({
        ...base,
        tourEnCours: 2,
        sesTours: [3],
        aujourdhui: '2026-12-20',
        cotisations: [
          { tour: 1, jour: '2026-12-09' }, // 2 jours de retard
          { tour: 2, jour: '2026-12-14' },
        ],
      }),
    ).toEqual({ jours: 2, montant: 2000 });
  });

  it('un tour pas encore payé compte jusqu’à aujourd’hui', () => {
    expect(
      amendeDeRetard({ ...base, tourEnCours: 2, sesTours: [3], aujourdhui: '2026-12-17', cotisations: [{ tour: 1, jour: '2026-12-07' }] }),
    ).toEqual({ jours: 3, montant: 3000 });
  });

  it('on ne cotise pas pour son propre tour', () => {
    expect(
      amendeDeRetard({ ...base, tourEnCours: 1, sesTours: [1], aujourdhui: '2026-12-10', cotisations: [] }),
    ).toEqual({ jours: 0, montant: 0 });
  });

  it('deux parts : aucun de ses deux tours ne compte', () => {
    expect(
      amendeDeRetard({ ...base, tourEnCours: 3, sesTours: [1, 3], aujourdhui: '2026-12-22', cotisations: [{ tour: 2, jour: '2026-12-14' }] }),
    ).toEqual({ jours: 0, montant: 0 });
  });

  it('pas commencée : pas d’amende', () => {
    expect(
      amendeDeRetard({ ...base, tourEnCours: 0, sesTours: [2], aujourdhui: '2026-12-01', cotisations: [] }),
    ).toEqual({ jours: 0, montant: 0 });
  });
});

describe('partsDesTours', () => {
  it('une part, deux parts, demi-part', () => {
    const parts = partsDesTours([['a'], ['b', 'c'], ['d'], ['a']]);
    expect(Object.fromEntries(parts)).toEqual({ a: 4, b: 1, c: 1, d: 2 });
  });

  it('refuse ce qui ne tient pas debout', () => {
    expect(() => partsDesTours([['a'], ['a'], ['a']])).toThrow('Deux parts au plus');
    expect(() => partsDesTours([['a', 'b'], ['a', 'c']])).toThrow('un seul tour');
    expect(() => partsDesTours([['a', 'b'], ['a']])).toThrow('tour entier');
    expect(() => partsDesTours([['a', 'a']])).toThrow('différentes');
    expect(() => partsDesTours([[]])).toThrow('une ou deux');
  });
});

describe('cotisationDe', () => {
  it('moitié, une fois, deux fois la cotisation du groupe', () => {
    expect([1, 2, 4].map((p) => cotisationDe(5000, p))).toEqual([2500, 5000, 10000]);
  });
});

describe('progressionObjectif', () => {
  const base = { nombreTours: 6, cagnotte: 30_000, tourEnCours: 2, toursRecus: [] as number[] };

  it('compte les cotisations faites sur celles à faire, sans le tour où l’on reçoit', () => {
    const p = progressionObjectif({ ...base, sesTours: [4], toursCotises: [1, 2, 4], demiParts: 2 });
    expect(p).toEqual({
      faites: 2,
      total: 5,
      pot: 30_000,
      prochainTour: 4,
      recus: 0,
      jetons: ['paye', 'paye', 'avenir', 'pot', 'avenir', 'avenir'],
    });
  });

  it('une demi-part touche la moitié du pot', () => {
    const p = progressionObjectif({ ...base, sesTours: [3], toursCotises: [], demiParts: 1 });
    expect(p.pot).toBe(15_000);
  });

  it('deux parts : deux pots, et le prochain tour est le premier pas encore passé', () => {
    const p = progressionObjectif({ ...base, sesTours: [1, 5], toursCotises: [2], demiParts: 4 });
    expect(p).toEqual({
      faites: 1,
      total: 4,
      pot: 60_000,
      prochainTour: 5,
      recus: 0,
      jetons: ['pot', 'paye', 'avenir', 'avenir', 'pot', 'avenir'],
    });
  });

  it('plus de tour à recevoir : pas de prochain tour', () => {
    const p = progressionObjectif({ ...base, sesTours: [1], toursCotises: [], demiParts: 2 });
    expect(p.prochainTour).toBeNull();
  });

  it('un tour passé sans cotisation est en retard', () => {
    const p = progressionObjectif({ ...base, tourEnCours: 4, sesTours: [6], toursCotises: [1, 3], demiParts: 2 });
    expect(p.jetons).toEqual(['paye', 'retard', 'paye', 'avenir', 'avenir', 'pot']);
  });

  it('un pot remis et confirmé devient un jeton reçu', () => {
    const p = progressionObjectif({ ...base, tourEnCours: 3, sesTours: [1, 5], toursCotises: [2], toursRecus: [1], demiParts: 4 });
    expect(p.recus).toBe(1);
    expect(p.jetons[0]).toBe('pot_recu');
    expect(p.jetons[4]).toBe('pot');
  });
});
