import { describe, expect, it } from 'vitest';
import { totaux } from './caisse.controller.js';

describe('totaux de caisse', () => {
  it('ce qui reste = ventes − achats − dépenses', () => {
    expect(
      totaux([
        { type: 'vente', montant: 15000 },
        { type: 'vente', montant: 5000 },
        { type: 'achat', montant: 12000 },
        { type: 'depense', montant: 1500 },
      ]),
    ).toEqual({ ventes: 20000, achats: 12000, depenses: 1500, reste: 6500 });
  });

  it('peut être négatif un jour d’approvisionnement', () => {
    expect(totaux([{ type: 'achat', montant: 30000 }]).reste).toBe(-30000);
  });
});
