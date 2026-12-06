import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { produits, stocks, type Vendeur } from '../db/schema.js';
import { FichiersService, TAILLE_MAX_PHOTO } from '../fichiers/fichiers.service.js';
import { estPeuFiable } from '../recherche/motif.js';
import { BadRequestException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';

const changerEtatSchema = z.object({
  etat: z.enum(['j_en_ai', 'peu', 'fini']),
  prixIndicatif: z.number().int().positive().max(100_000_000).nullable().optional(),
  // Heure du changement sur le téléphone : hors-ligne, c'est elle qui départage (le plus récent gagne).
  misAJourLe: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
});

/** « Mon stock » (section 5.1). */
@Controller('moi/stock')
export class StocksController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly fichiers: FichiersService,
  ) {}

  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db
      .select({ stock: stocks, produit: produits })
      .from(stocks)
      .innerJoin(produits, eq(produits.id, stocks.produitId))
      .where(eq(stocks.vendeurId, moi.id))
      .orderBy(asc(produits.nom));
    return lignes.map(({ stock, produit }) => ({
      produit,
      etat: stock.etat,
      prixIndicatif: stock.prixIndicatif,
      photo: stock.photo,
      misAJourLe: stock.misAJourLe,
      peuFiable: estPeuFiable(stock.misAJourLe),
    }));
  }

  /**
   * Photo de l'article chez moi : les collègues la voient quand ils cherchent ce produit.
   * Le produit doit déjà être dans mon stock (la file du téléphone envoie le stock avant la photo).
   */
  @Post(':produitId/photo')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: TAILLE_MAX_PHOTO, files: 1 } }))
  async photo(
    @CurrentUser() moi: Vendeur,
    @Param('produitId', { schema: z.uuid() }) produitId: string,
    @UploadedFile() photo: Express.Multer.File,
  ) {
    const condition = and(eq(stocks.vendeurId, moi.id), eq(stocks.produitId, produitId));
    const [existant] = await this.db.select({ id: stocks.id }).from(stocks).where(condition);
    if (!existant) throw new NotFoundException('Produit absent de votre stock');
    const chemin = await this.fichiers.enregistrerPhoto(photo);
    const [stock] = await this.db.update(stocks).set({ photo: chemin }).where(condition).returning();
    return { produitId, photo: stock.photo };
  }

  /**
   * Change l'état d'un produit (J'en ai, Peu, Fini). Rejouable sans risque :
   * l'application renvoie sa file d'attente au retour du réseau, et un changement
   * plus ancien que celui déjà enregistré est ignoré.
   */
  @Put(':produitId')
  async changerEtat(
    @CurrentUser() moi: Vendeur,
    @Param('produitId', { schema: z.uuid() }) produitId: string,
    @Body({ schema: changerEtatSchema }) body: z.infer<typeof changerEtatSchema>,
  ) {
    // Une horloge de téléphone en avance ne doit pas bloquer les changements suivants.
    const misAJourLe = new Date(Math.min(body.misAJourLe.getTime(), Date.now()));
    const valeurs = { etat: body.etat, prixIndicatif: body.prixIndicatif ?? null, misAJourLe };
    try {
      await this.db
        .insert(stocks)
        .values({ vendeurId: moi.id, produitId, ...valeurs })
        .onConflictDoUpdate({
          target: [stocks.vendeurId, stocks.produitId],
          set: {
            etat: sql`excluded.etat`,
            prixIndicatif: sql`excluded.prix_indicatif`,
            misAJourLe: sql`excluded.mis_a_jour_le`,
          },
          setWhere: lt(stocks.misAJourLe, sql`excluded.mis_a_jour_le`),
        });
    } catch (error) {
      if (codeErreur(error) === '23503') throw new BadRequestException('Produit inconnu');
      throw error;
    }
    const [stock] = await this.db
      .select()
      .from(stocks)
      .where(and(eq(stocks.vendeurId, moi.id), eq(stocks.produitId, produitId)));

    // Alerte de pénurie (section 5.2), au plus une fois par produit et par jour.
    if (stock.etat !== 'j_en_ai' && stock.etat === body.etat && moi.reseauActif) {
      const jour = new Date().toISOString().slice(0, 10);
      await this.file.add(
        MESSAGE.penurie,
        { vendeurId: moi.id, produitId },
        { ...OPTIONS_TRAVAIL, jobId: `penurie-${moi.id}-${produitId}-${jour}-${stock.etat}` },
      );
    }
    return {
      produitId,
      etat: stock.etat,
      prixIndicatif: stock.prixIndicatif,
      photo: stock.photo,
      misAJourLe: stock.misAJourLe,
      peuFiable: estPeuFiable(stock.misAJourLe),
    };
  }
}

function codeErreur(error: unknown): string | undefined {
  for (let e = error as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code) return e.code;
  }
  return undefined;
}
