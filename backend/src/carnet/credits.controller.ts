import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { normaliserTelephone } from '../auth/telephone.js';
import type { Database } from '../db/database.js';
import { credits, paiementsCredit, type Credit, type Vendeur } from '../db/schema.js';
import { etatCredit, jourLocal } from './etat-credit.js';

const MONTANT_MAX = 100_000_000; // francs congolais

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone : noté même sans réseau, renvoyé sans doublon
  clientNom: z.string().trim().min(1).max(80),
  clientTelephone: z.string().trim().max(30).nullable().optional(),
  objet: z.string().trim().max(120).nullable().optional(),
  montant: z.number().int().positive().max(MONTANT_MAX),
  echeance: z.iso.date().nullable().optional(),
});
const paiementSchema = z.object({
  id: z.uuid(), // créé par le téléphone : un renvoi ne compte pas deux fois
  montant: z.number().int().positive().max(MONTANT_MAX),
});

/**
 * Carnet de crédit client (ajout du 4 décembre 2026) : « je te paie demain ».
 * Chaque vendeur ne voit que son carnet. Pata n'écrit jamais au client : le vendeur
 * le relance lui-même, par SMS ou WhatsApp depuis son téléphone.
 */
@Controller('credits')
export class CreditsController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Ce qu'on me doit encore en premier, puis les crédits soldés (les 200 derniers). */
  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
      .select()
      .from(credits)
      .where(eq(credits.vendeurId, moi.id))
      .orderBy(desc(credits.creeLe))
      .limit(200);
    const payes = await this.payes(lignes.map((c) => c.id));
    const aujourdhui = jourLocal();
    const liste = lignes.map((c) => this.dto(c, payes.get(c.id) ?? 0, aujourdhui));
    const rang = { en_retard: 0, aujourdhui: 1, a_payer: 2, solde: 3 } as const;
    return liste.sort((a, b) => rang[a.etat] - rang[b.etat]);
  }

  @Post()
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    let telephone: string | null = null;
    if (body.clientTelephone) {
      telephone = normaliserTelephone(body.clientTelephone);
      if (!telephone) throw new BadRequestException('Numéro du client invalide');
    }
    await this.db
      .insert(credits)
      .values({
        id: body.id,
        vendeurId: moi.id,
        clientNom: body.clientNom,
        clientTelephone: telephone,
        objet: body.objet || null,
        montant: body.montant,
        echeance: body.echeance ?? null,
      })
      .onConflictDoNothing({ target: credits.id });
    const credit = await this.charger(body.id, moi);
    if (!credit) throw new ConflictException('Identifiant déjà utilisé');
    return this.dto(credit, (await this.payes([credit.id])).get(credit.id) ?? 0, jourLocal());
  }

  /** « Il a payé » : tout ou une partie. Refusé si c'est plus que ce qui reste à payer. */
  @Post(':id/paiements')
  async payer(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: paiementSchema }) body: z.infer<typeof paiementSchema>,
  ) {
    return this.db.transaction(async (tx) => {
      // Verrou sur le crédit : deux paiements envoyés en même temps ne dépassent pas le montant.
      const [credit] = await tx
        .select()
        .from(credits)
        .where(and(eq(credits.id, id), eq(credits.vendeurId, moi.id)))
        .for('update');
      if (!credit) throw new NotFoundException('Crédit introuvable');

      const [existant] = await tx.select().from(paiementsCredit).where(eq(paiementsCredit.id, body.id));
      if (existant) {
        if (existant.creditId !== id) throw new ConflictException('Identifiant déjà utilisé');
      } else {
        const [{ paye }] = await tx
          .select({ paye: sql<number>`coalesce(sum(${paiementsCredit.montant}), 0)::int` })
          .from(paiementsCredit)
          .where(eq(paiementsCredit.creditId, id));
        if (paye + body.montant > credit.montant) {
          throw new ConflictException(`Il reste seulement ${credit.montant - paye} FC à payer`);
        }
        await tx.insert(paiementsCredit).values({ id: body.id, creditId: id, montant: body.montant });
      }
      const [{ paye }] = await tx
        .select({ paye: sql<number>`coalesce(sum(${paiementsCredit.montant}), 0)::int` })
        .from(paiementsCredit)
        .where(eq(paiementsCredit.creditId, id));
      return this.dto(credit, paye, jourLocal());
    });
  }

  /** Effacer une erreur de saisie. */
  @Delete(':id')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const [ligne] = await this.db
      .delete(credits)
      .where(and(eq(credits.id, id), eq(credits.vendeurId, moi.id)))
      .returning({ id: credits.id });
    if (!ligne) throw new NotFoundException('Crédit introuvable');
  }

  private async charger(id: string, moi: Vendeur): Promise<Credit | undefined> {
    const [credit] = await this.db
      .select()
      .from(credits)
      .where(and(eq(credits.id, id), eq(credits.vendeurId, moi.id)));
    return credit;
  }

  private async payes(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const lignes = await this.db
      .select({ creditId: paiementsCredit.creditId, paye: sql<number>`sum(${paiementsCredit.montant})::int` })
      .from(paiementsCredit)
      .where(inArray(paiementsCredit.creditId, ids))
      .groupBy(paiementsCredit.creditId);
    return new Map(lignes.map((l) => [l.creditId, l.paye]));
  }

  private dto(c: Credit, paye: number, aujourdhui: string) {
    return {
      id: c.id,
      clientNom: c.clientNom,
      clientTelephone: c.clientTelephone,
      objet: c.objet,
      montant: c.montant,
      paye,
      reste: c.montant - paye,
      echeance: c.echeance,
      etat: etatCredit(c.montant, paye, c.echeance, aujourdhui),
      creeLe: c.creeLe,
    };
  }
}
