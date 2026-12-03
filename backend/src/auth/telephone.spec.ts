import { normaliserTelephone } from './telephone.js';

describe('normaliserTelephone', () => {
  it.each([
    ['+243 81 234 5678', '+243812345678'],
    ['243812345678', '+243812345678'],
    ['00243812345678', '+243812345678'],
    ['0812345678', '+243812345678'],
    ['812345678', '+243812345678'],
    ['0991234567', '+243991234567'],
  ])('%s → %s', (saisie, attendu) => {
    expect(normaliserTelephone(saisie)).toBe(attendu);
  });

  it.each(['', '12345', '+33612345678', '0712345678', '08123456789', 'abc'])(
    'refuse %s',
    (saisie) => {
      expect(normaliserTelephone(saisie)).toBeNull();
    },
  );
});
