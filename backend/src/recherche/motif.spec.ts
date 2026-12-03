import { estPeuFiable, motifRecherche } from './motif.js';

describe('motifRecherche', () => {
  it('cherche le texte n’importe où dans le nom', () => {
    expect(motifRecherche(' oignons ')).toBe('%oignons%');
  });

  it('neutralise les jokers envoyés par le client', () => {
    expect(motifRecherche('50%_')).toBe('%50\\%\\_%');
  });
});

describe('estPeuFiable', () => {
  const maintenant = new Date('2026-12-02T10:00:00Z');

  it('un stock mis à jour ce matin est fiable', () => {
    expect(estPeuFiable(new Date('2026-12-02T06:00:00Z'), maintenant)).toBe(false);
  });

  it('un stock de plus d’une journée est peu fiable', () => {
    expect(estPeuFiable(new Date('2026-12-01T09:59:00Z'), maintenant)).toBe(true);
  });
});
