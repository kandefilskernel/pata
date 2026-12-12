import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, isNotNull, lte, max, ne } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { stocks, vendeurs, type Vendeur } from '../db/schema.js';

export type ChangementsProfil = Partial<
  Pick<
    Vendeur,
    'nom' | 'marcheId' | 'categoriePrincipale' | 'emplacement' | 'photoEtal' | 'langue' | 'reseauActif' | 'heuresOuverture'
  >
>;

@Injectable()
export class VendeursRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Une personne, un compte (section 11) : le numéro est unique, le compte est créé à la première connexion. */
  async trouverOuCreer(telephone: string): Promise<Vendeur> {
    await this.db.insert(vendeurs).values({ telephone }).onConflictDoNothing({ target: vendeurs.telephone });
    const [vendeur] = await this.db.select().from(vendeurs).where(eq(vendeurs.telephone, telephone));
    return vendeur;
  }

  async trouverParTelephone(telephone: string): Promise<Vendeur | null> {
    const [vendeur] = await this.db.select().from(vendeurs).where(eq(vendeurs.telephone, telephone));
    return vendeur ?? null;
  }

  async trouverParId(id: string): Promise<Vendeur | null> {
    const [vendeur] = await this.db.select().from(vendeurs).where(eq(vendeurs.id, id));
    return vendeur ?? null;
  }

  /** Suspension temporaire arrivée à son terme : le compte redevient visible du réseau tout de suite. */
  async leverSuspension(id: string): Promise<void> {
    await this.db
      .update(vendeurs)
      .set({ suspendu: false, suspenduJusquA: null, motifSuspension: null })
      .where(and(eq(vendeurs.id, id), eq(vendeurs.suspendu, true), lte(vendeurs.suspenduJusquA, new Date())));
  }

  async mettreAJour(id: string, changements: ChangementsProfil & { jetonPush?: string | null }): Promise<Vendeur> {
    try {
      const [vendeur] = await this.db.update(vendeurs).set(changements).where(eq(vendeurs.id, id)).returning();
      if (!vendeur) throw new NotFoundException('Vendeur introuvable');
      return vendeur;
    } catch (error) {
      if (estViolationCleEtrangere(error)) throw new BadRequestException('Marché inconnu');
      throw error;
    }
  }

  /** Dernière mise à jour du stock de chaque vendeur : le signe qu'il est vraiment là. */
  async derniereActivite(ids: string[]): Promise<Map<string, Date>> {
    const resultat = new Map<string, Date>();
    if (ids.length === 0) return resultat;
    const lignes = await this.db
      .select({ vendeurId: stocks.vendeurId, dernier: max(stocks.misAJourLe) })
      .from(stocks)
      .where(inArray(stocks.vendeurId, ids))
      .groupBy(stocks.vendeurId);
    for (const l of lignes) if (l.dernier) resultat.set(l.vendeurId, new Date(l.dernier));
    return resultat;
  }

  /** Vendeurs du même marché qui partagent leur stock (écran « Mon réseau »). */
  proches(moi: Vendeur): Promise<Vendeur[]> {
    if (!moi.marcheId) return Promise.resolve([]);
    return this.db
      .select()
      .from(vendeurs)
      .where(
        and(
          eq(vendeurs.marcheId, moi.marcheId),
          eq(vendeurs.reseauActif, true), eq(vendeurs.suspendu, false),
          ne(vendeurs.id, moi.id),
          isNotNull(vendeurs.nom),
        ),
      )
      .orderBy(asc(vendeurs.emplacement))
      .limit(100);
  }
}

/** Un vendeur est « actif » s'il a mis son stock à jour dans les derniers jours. */
export const JOURS_ACTIF = 3;

function estViolationCleEtrangere(error: unknown): boolean {
  for (let e = error as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === '23503') return true;
  }
  return false;
}
