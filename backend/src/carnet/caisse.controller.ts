import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { operationsCaisse, type Vendeur } from '../db/schema.js';
import { jourLocal } from './etat-credit.js';

const JOURS_PASSES_MAX = 60;

const jourSchema = z.object({ jour: z.iso.date().optional() });

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone : noté même sans réseau, renvoyé sans doublon
  type: z.enum(['vente', 'achat', 'depense']),
  montant: z.number().int().positive().max(100_000_000),
  libelle: z.string().trim().max(120).nullable().optional(),
  jour: z.iso.date().optional(), // par défaut aujourd'hui (le téléphone l'envoie s'il était hors-ligne)
});

function ilYa(jours: number, depuis = jourLocal()): string {
  const [a, m, j] = depuis.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j - jours)).toISOString().slice(0, 10);
}

/** Totaux d'une liste d'opérations, et ce qui reste : ventes moins achats et dépenses. */
export function totaux(operations: { type: 'vente' | 'achat' | 'depense'; montant: number }[]) {
  const somme = (type: string) => operations.filter((o) => o.type === type).reduce((t, o) => t + o.montant, 0);
  const ventes = somme('vente');
  const achats = somme('achat');
  const depenses = somme('depense');
  return { ventes, achats, depenses, reste: ventes - achats - depenses };
}

/** Petit cahier de caisse (ajout du 4 décembre 2026) : « combien j'ai gagné aujourd'hui ». Privé à chaque vendeur. */
@Controller('caisse')
export class CaisseController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Les opérations d'un jour (aujourd'hui par défaut) et leurs totaux. */
  @Get()
  async jour(@CurrentUser() moi: Vendeur, @Query({ schema: jourSchema }) query: z.infer<typeof jourSchema>) {
    const leJour = query.jour ?? jourLocal();
    const operations = await this.db
      .select()
      .from(operationsCaisse)
      .where(and(eq(operationsCaisse.vendeurId, moi.id), eq(operationsCaisse.jour, leJour)))
      .orderBy(desc(operationsCaisse.creeLe));
    return {
      jour: leJour,
      ...totaux(operations),
      operations: operations.map((o) => ({ id: o.id, type: o.type, montant: o.montant, libelle: o.libelle, creeLe: o.creeLe })),
    };
  }

  /** Les 7 derniers jours, jour par jour (les jours sans rien noté n'apparaissent pas). */
  @Get('semaine')
  async semaine(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
      .select({
        jour: operationsCaisse.jour,
        type: operationsCaisse.type,
        montant: sql<number>`sum(${operationsCaisse.montant})::int`,
      })
      .from(operationsCaisse)
      .where(and(eq(operationsCaisse.vendeurId, moi.id), gte(operationsCaisse.jour, ilYa(6)), lte(operationsCaisse.jour, jourLocal())))
      .groupBy(operationsCaisse.jour, operationsCaisse.type)
      .orderBy(asc(operationsCaisse.jour));
    const jours = [...new Set(lignes.map((l) => l.jour))];
    return jours.map((jour) => ({ jour, ...totaux(lignes.filter((l) => l.jour === jour)) }));
  }

  @Post()
  async noter(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    const aujourdhui = jourLocal();
    const jour = body.jour ?? aujourdhui;
    if (jour > aujourdhui) throw new BadRequestException('Ce jour n’est pas encore arrivé');
    if (jour < ilYa(JOURS_PASSES_MAX, aujourdhui)) throw new BadRequestException('Ce jour est trop ancien');
    await this.db
      .insert(operationsCaisse)
      .values({ id: body.id, vendeurId: moi.id, type: body.type, montant: body.montant, libelle: body.libelle || null, jour })
      .onConflictDoNothing({ target: operationsCaisse.id });
    const [operation] = await this.db.select().from(operationsCaisse).where(eq(operationsCaisse.id, body.id));
    if (operation.vendeurId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');
    return { id: operation.id, type: operation.type, montant: operation.montant, libelle: operation.libelle, jour: operation.jour };
  }

  /** Effacer une erreur de saisie. */
  @Delete(':id')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const [ligne] = await this.db
      .delete(operationsCaisse)
      .where(and(eq(operationsCaisse.id, id), eq(operationsCaisse.vendeurId, moi.id)))
      .returning({ id: operationsCaisse.id });
    if (!ligne) throw new NotFoundException('Opération introuvable');
  }
}
