import { z } from 'zod';

/** Pagination côté serveur : les listes de l'administration ne renvoient jamais tout d'un coup. */
export const TAILLE_MAX_PAGE = 100;

export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  taille: z.coerce.number().int().min(1).max(TAILLE_MAX_PAGE).default(25),
});

export type DemandePage = z.infer<typeof pageSchema>;

export interface Page<T> {
  elements: T[];
  total: number;
  page: number;
  taille: number;
  pages: number;
}

export function decalage({ page, taille }: DemandePage): number {
  return (page - 1) * taille;
}

export function enPage<T>(elements: T[], total: number, { page, taille }: DemandePage): Page<T> {
  return { elements, total, page, taille, pages: Math.max(1, Math.ceil(total / taille)) };
}
