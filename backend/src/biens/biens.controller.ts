import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { FileInterceptor } from '@nestjs/platform-express';
import { and, desc, eq, ilike, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { biens, devise, statutBien, typeBien, vendeurs, type Bien, type Vendeur } from '../db/schema.js';
import { FichiersService, TAILLE_MAX_PHOTO } from '../fichiers/fichiers.service.js';
import { motifRecherche } from '../recherche/motif.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { VendeursRepository } from '../vendeurs/vendeurs.repository.js';
import { normaliser, verifierPeutPublier } from './biens.regles.js';

const texteCourt = (max: number) => z.string().trim().min(1).max(max);
const facultatif = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((t) => t || null)
    .nullable();

const champsSchema = z.object({
  quartier: texteCourt(80),
  prix: z.number().int().positive().max(1_000_000_000),
  devise: z.enum(devise.enumValues),
  chambres: z.number().int().min(0).max(50).nullable(),
  garantieMois: z.number().int().min(0).max(36).nullable(),
  commission: facultatif(60),
  description: facultatif(300),
});
const publierSchema = champsSchema
  .partial({ devise: true, chambres: true, garantieMois: true, commission: true, description: true })
  .extend({ type: z.enum(typeBien.enumValues) });
const modifierSchema = champsSchema.partial().extend({ statut: z.enum(statutBien.enumValues).optional() });
const chercherSchema = z.object({
  type: z.enum(typeBien.enumValues).optional(),
  quartier: z.string().trim().max(80).optional(),
  prixMax: z.coerce.number().int().positive().optional(),
  devise: z.enum(devise.enumValues).optional(),
});

/**
 * Maisons à louer, maisons et terrains à vendre (étape 2 des métiers). Le commissionnaire ou le vendeur de
 * terrains publie ; tout le réseau de la même ville cherche, puis appelle ou écrit sur WhatsApp.
 */
@Controller('biens')
export class BiensController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly vendeurs: VendeursRepository,
    private readonly fichiers: FichiersService,
    private readonly reputation: ReputationService,
  ) {}

  /** « Maisons et terrains » : les biens disponibles de ma ville, les plus récents d'abord. */
  @Get()
  async chercher(@CurrentUser() moi: Vendeur, @Query({ schema: chercherSchema }) query: z.infer<typeof chercherSchema>) {
    const ville = await this.vendeurs.villeDe(moi);
    if (!ville) return [];
    const lignes = await this.db
      .select({ bien: biens, auteur: vendeurs })
      .from(biens)
      .innerJoin(vendeurs, eq(vendeurs.id, biens.auteurId))
      .where(
        and(
          sql`lower(${biens.ville}) = lower(${ville})`,
          eq(biens.statut, 'disponible'),
          eq(vendeurs.suspendu, false),
          query.type ? eq(biens.type, query.type) : undefined,
          query.quartier ? ilike(biens.quartier, motifRecherche(query.quartier)) : undefined,
          // Un prix maximum se compare dans une seule monnaie : sans devise choisie, les dollars.
          query.prixMax ? and(lte(biens.prix, query.prixMax), eq(biens.devise, query.devise ?? 'USD')) : undefined,
        ),
      )
      .orderBy(desc(biens.creeLe))
      .limit(100);
    const reputations = await this.reputation.de([...new Set(lignes.map((l) => l.auteur.id))]);
    return lignes.map(({ bien, auteur }) => ({ ...bienDto(bien), auteur: collegueDto(auteur, reputations.get(auteur.id)) }));
  }

  /** « Mes annonces » : toutes les miennes, même louées ou vendues. */
  @Get('miens')
  async miens(@CurrentUser() moi: Vendeur) {
    const lignes = await this.db.select().from(biens).where(eq(biens.auteurId, moi.id)).orderBy(desc(biens.creeLe));
    return lignes.map(bienDto);
  }

  @Post()
  async publier(@CurrentUser() moi: Vendeur, @Body({ schema: publierSchema }) body: z.infer<typeof publierSchema>) {
    verifierPeutPublier(moi.metier, body.type);
    const ville = await this.vendeurs.villeDe(moi);
    if (!ville) throw new BadRequestException('Choisissez d’abord votre ville dans votre profil');
    const champs = normaliser(body.type, body);
    const [bien] = await this.db
      .insert(biens)
      .values({ ...champs, auteurId: moi.id, ville })
      .returning();
    return bienDto(bien);
  }

  /** Changer le prix, le statut (« loué », « vendu », de nouveau « disponible »)… */
  @Patch(':id')
  async modifier(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: modifierSchema }) body: z.infer<typeof modifierSchema>,
  ) {
    const bien = await this.leMien(moi, id);
    const [modifie] = await this.db
      .update(biens)
      .set({ ...normaliser(bien.type, body), misAJourLe: new Date() })
      .where(eq(biens.id, id))
      .returning();
    return bienDto(modifie);
  }

  @Post(':id/photo')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: TAILLE_MAX_PHOTO, files: 1 } }))
  async photo(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @UploadedFile() photo: Express.Multer.File,
  ) {
    const bien = await this.leMien(moi, id);
    const chemin = await this.fichiers.enregistrerPhoto(photo);
    const [modifie] = await this.db
      .update(biens)
      .set({ photo: chemin, misAJourLe: new Date() })
      .where(eq(biens.id, id))
      .returning();
    if (bien.photo) await this.fichiers.supprimerPhoto(bien.photo);
    return bienDto(modifie);
  }

  @Delete(':id')
  @HttpCode(204)
  async retirer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const bien = await this.leMien(moi, id);
    await this.db.delete(biens).where(eq(biens.id, id));
    if (bien.photo) await this.fichiers.supprimerPhoto(bien.photo);
  }

  private async leMien(moi: Vendeur, id: string): Promise<Bien> {
    const [bien] = await this.db.select().from(biens).where(eq(biens.id, id));
    if (!bien) throw new NotFoundException('Annonce introuvable');
    if (bien.auteurId !== moi.id) throw new ForbiddenException('Ce n’est pas votre annonce');
    return bien;
  }
}

function bienDto(b: Bien) {
  return {
    id: b.id,
    type: b.type,
    ville: b.ville,
    quartier: b.quartier,
    prix: b.prix,
    devise: b.devise,
    chambres: b.chambres,
    garantieMois: b.garantieMois,
    commission: b.commission,
    description: b.description,
    photo: b.photo,
    statut: b.statut,
    creeLe: b.creeLe,
  };
}
