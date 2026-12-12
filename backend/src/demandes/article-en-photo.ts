/**
 * Demande « photo seule » : la vendeuse montre l'article du client en photo, sans savoir (ou pouvoir
 * écrire) son nom. La demande se rattache à ce produit fixe du catalogue, sans catégorie : elle part donc
 * à tout le réseau ouvert du marché, et les collègues la reconnaissent à la photo.
 */
export const ARTICLE_EN_PHOTO = 'Article en photo';

export function estArticleEnPhoto(nom: string | null | undefined): boolean {
  return nom?.toLowerCase() === ARTICLE_EN_PHOTO.toLowerCase();
}
