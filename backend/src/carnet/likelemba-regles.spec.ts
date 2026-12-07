import { amendeDeRetard, tirerOrdre } from './likelemba-regles.js';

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
        sonTour: 3,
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
        sonTour: 3,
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
      amendeDeRetard({ ...base, tourEnCours: 2, sonTour: 3, aujourdhui: '2026-12-17', cotisations: [{ tour: 1, jour: '2026-12-07' }] }),
    ).toEqual({ jours: 3, montant: 3000 });
  });

  it('on ne cotise pas pour son propre tour', () => {
    expect(
      amendeDeRetard({ ...base, tourEnCours: 1, sonTour: 1, aujourdhui: '2026-12-10', cotisations: [] }),
    ).toEqual({ jours: 0, montant: 0 });
  });

  it('pas commencée : pas d’amende', () => {
    expect(
      amendeDeRetard({ ...base, tourEnCours: 0, sonTour: 2, aujourdhui: '2026-12-01', cotisations: [] }),
    ).toEqual({ jours: 0, montant: 0 });
  });
});
