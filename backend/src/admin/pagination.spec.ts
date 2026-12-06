import { decalage, enPage, pageSchema } from './pagination.js';

describe('pagination', () => {
  it('prend la page 1 de 25 par défaut et lit les nombres de la requête', () => {
    expect(pageSchema.parse({})).toEqual({ page: 1, taille: 25 });
    expect(pageSchema.parse({ page: '3', taille: '50' })).toEqual({ page: 3, taille: 50 });
  });

  it('refuse les pages trop grandes ou nulles', () => {
    expect(pageSchema.safeParse({ taille: '101' }).success).toBe(false);
    expect(pageSchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('calcule le décalage et le nombre de pages', () => {
    expect(decalage({ page: 3, taille: 20 })).toBe(40);
    expect(enPage(['a'], 41, { page: 3, taille: 20 })).toEqual({ elements: ['a'], total: 41, page: 3, taille: 20, pages: 3 });
    expect(enPage([], 0, { page: 1, taille: 20 }).pages).toBe(1);
  });
});
