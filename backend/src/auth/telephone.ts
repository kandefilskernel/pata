/**
 * Ramène un numéro congolais à la forme +243XXXXXXXXX.
 * Accepte « +243 81 234 5678 », « 243812345678 », « 0812345678 » ou « 812345678 ».
 * Renvoie null si ce n'est pas un numéro mobile de RDC (9 chiffres après 243, commençant par 8 ou 9).
 */
export function normaliserTelephone(saisie: string): string | null {
  let chiffres = saisie.replace(/[\s().-]/g, '');
  if (chiffres.startsWith('+')) chiffres = chiffres.slice(1);
  if (chiffres.startsWith('00')) chiffres = chiffres.slice(2);
  if (!/^\d+$/.test(chiffres)) return null;

  if (chiffres.startsWith('243')) chiffres = chiffres.slice(3);
  else if (chiffres.startsWith('0')) chiffres = chiffres.slice(1);

  return /^[89]\d{8}$/.test(chiffres) ? `+243${chiffres}` : null;
}
