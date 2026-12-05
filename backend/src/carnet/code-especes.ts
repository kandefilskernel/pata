import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Code de remise en espèces (likelemba). Le receveur l'affiche sur son téléphone, même sans réseau
 * ni données : QR (8 chiffres) ou code PIN à 4 chiffres à dire au cotisant. Le cotisant le saisit
 * dans sa déclaration ; le serveur, qui connaît la clé du receveur, vérifie la concordance.
 *
 * Même calcul que mobile/lib/donnees/code_especes.dart : ne changer l'un sans l'autre.
 */

/** Durée d'une fenêtre de code : 10 minutes. */
export const FENETRE_SECONDES = 600;
/** Horloges de téléphone décalées, déclaration notée puis envoyée plus tard : ± 1 h autour de la déclaration. */
export const TOLERANCE_FENETRES = 6;

export function fenetre(instant: Date): number {
  return Math.floor(instant.getTime() / 1000 / FENETRE_SECONDES);
}

/** Le code à `chiffres` chiffres (4 pour le PIN, 8 pour le QR). */
export function codeEspeces(
  cle: string,
  likelembaId: string,
  tour: number,
  payeurId: string,
  f: number,
  chiffres: 4 | 8,
): string {
  const mac = createHmac('sha256', cle)
    .update(`${likelembaId}|${tour}|${payeurId}|${f}`)
    .digest();
  const nombre = mac.readUInt32BE(0) % 10 ** chiffres;
  return nombre.toString().padStart(chiffres, '0');
}

/** Vrai si le code saisi correspond à une fenêtre proche de l'heure de déclaration. */
export function codeConcorde(
  code: string,
  cle: string,
  likelembaId: string,
  tour: number,
  payeurId: string,
  declareLe: Date,
): boolean {
  if (!/^(\d{4}|\d{8})$/.test(code)) return false;
  const chiffres = code.length as 4 | 8;
  const centre = fenetre(declareLe);
  for (let d = -TOLERANCE_FENETRES; d <= TOLERANCE_FENETRES; d++) {
    const attendu = codeEspeces(
      cle,
      likelembaId,
      tour,
      payeurId,
      centre + d,
      chiffres,
    );
    if (timingSafeEqual(Buffer.from(attendu), Buffer.from(code))) return true;
  }
  return false;
}
