import { estSuspendu, suspensionEchue } from './suspension.js';

describe('suspension', () => {
  const maintenant = new Date('2026-12-06T12:00:00Z');

  it('garde suspendu un compte sans date de fin', () => {
    expect(estSuspendu({ suspendu: true, suspenduJusquA: null }, maintenant)).toBe(true);
  });

  it('lève la suspension temporaire à sa date de fin', () => {
    expect(estSuspendu({ suspendu: true, suspenduJusquA: new Date('2026-12-07T00:00:00Z') }, maintenant)).toBe(true);
    const finie = { suspendu: true, suspenduJusquA: new Date('2026-12-06T11:00:00Z') };
    expect(estSuspendu(finie, maintenant)).toBe(false);
    expect(suspensionEchue(finie, maintenant)).toBe(true);
  });

  it('ne touche pas un compte actif', () => {
    expect(estSuspendu({ suspendu: false, suspenduJusquA: null }, maintenant)).toBe(false);
    expect(suspensionEchue({ suspendu: false, suspenduJusquA: null }, maintenant)).toBe(false);
  });
});
