/**
 * Heures d'ouverture (section 5.2) : « HH:MM-HH:MM », heure de Lubumbashi (UTC+2, sans heure d'été).
 * Sert à ne pas faire appeler un vendeur quand son étal est fermé.
 */
export const FORMAT_HEURES = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

const DECALAGE_LUBUMBASHI_MS = 2 * 60 * 60_000;

function enMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Vrai si l'étal est ouvert maintenant, faux s'il est fermé, null si les heures ne sont pas renseignées. */
export function estOuvert(heures: string | null | undefined, maintenant = new Date()): boolean | null {
  if (!heures || !FORMAT_HEURES.test(heures)) return null;
  const [ouverture, fermeture] = heures.split('-').map(enMinutes);
  const local = new Date(maintenant.getTime() + DECALAGE_LUBUMBASHI_MS);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  // Une plage qui passe minuit (ex. 18:00-02:00) est ouverte avant OU après minuit.
  return ouverture <= fermeture
    ? minutes >= ouverture && minutes < fermeture
    : minutes >= ouverture || minutes < fermeture;
}
