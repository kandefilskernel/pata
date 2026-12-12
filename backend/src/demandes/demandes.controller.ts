import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Queue } from 'bullmq';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { demandes, produits, type Demande, type Vendeur } from '../db/schema.js';
import { ARTICLE_EN_PHOTO } from './article-en-photo.js';
import { FichiersService, TAILLE_MAX_PHOTO } from '../fichiers/fichiers.service.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL, type TravailDiffusion } from '../notifications/files.js';

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone : la demande peut être faite hors-ligne et renvoyée sans doublon
  // Sans produit : demande « photo seule » (la photo est alors obligatoire, voir article-en-photo.ts).
  produitId: z.uuid().optional(),
  diffuseeAuReseau: z.boolean(),
  // Une photo suit : on attend qu'elle arrive pour prévenir le réseau, afin que tous la voient.
  avecPhoto: z.boolean().optional(),
});

/** Si la photo annoncée n'arrive pas (refusée, téléphone coupé…), le réseau est prévenu quand même. */
export const ATTENTE_PHOTO_MS = 60_000;

@Controller('demandes')
export class DemandesController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly diffusion: Queue<TravailDiffusion>,
    private readonly fichiers: FichiersService,
  ) {}

  /** « Prévenir tout le réseau » : enregistre la demande et lance sa diffusion en arrière-plan. */
  @Post()
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (body.diffuseeAuReseau && (!moi.reseauActif || !moi.marcheId)) {
      throw new ForbiddenException('Activez le réseau pour prévenir vos collègues');
    }

    if (!body.produitId && !body.avecPhoto) {
      throw new BadRequestException('Indiquez le produit ou prenez-le en photo');
    }
    const produitId = body.produitId ?? (await this.articleEnPhoto());

    try {
      await this.db
        .insert(demandes)
        .values({ id: body.id, vendeurId: moi.id, produitId, diffuseeAuReseau: body.diffuseeAuReseau })
        .onConflictDoNothing({ target: demandes.id });
    } catch (error) {
      if (codeErreur(error) === '23503') throw new NotFoundException('Produit inconnu');
      throw error;
    }

    let demande = await this.trouver(moi, body.id);
    if (body.diffuseeAuReseau && !demande.diffuseeAuReseau) {
      [demande] = await this.db
        .update(demandes)
        .set({ diffuseeAuReseau: true })
        .where(eq(demandes.id, demande.id))
        .returning();
    }
    if (demande.diffuseeAuReseau) {
      // jobId fixe : renvoyer la même demande ne la diffuse pas deux fois.
      const attendrePhoto = body.avecPhoto === true && !demande.photoArticle;
      await this.diffusion.add(
        MESSAGE.diffuser,
        { demandeId: demande.id },
        { ...OPTIONS_TRAVAIL, jobId: idDiffusion(demande.id), ...(attendrePhoto ? { delay: ATTENTE_PHOTO_MS } : {}) },
      );
    }
    return demandeDto(demande);
  }

  /** Photo de l'article (Pata-modifications.md), envoyée après la demande. */
  @Post(':id/photo')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: TAILLE_MAX_PHOTO, files: 1 } }))
  async photo(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @UploadedFile() photo: Express.Multer.File,
  ) {
    // La demande d'un autre vendeur est simplement « introuvable ».
    const [existante] = await this.db
      .select({ id: demandes.id })
      .from(demandes)
      .where(and(eq(demandes.id, id), eq(demandes.vendeurId, moi.id)));
    if (!existante) throw new NotFoundException('Demande introuvable');
    const chemin = await this.fichiers.enregistrerPhoto(photo);
    const [demande] = await this.db
      .update(demandes)
      .set({ photoArticle: chemin })
      .where(and(eq(demandes.id, id), eq(demandes.vendeurId, moi.id)))
      .returning();
    // La diffusion attendait cette photo : elle part maintenant.
    const diffusion = await this.diffusion.getJob(idDiffusion(id));
    if (diffusion && (await diffusion.isDelayed())) await diffusion.promote();
    return demandeDto(demande);
  }

  /** Le produit fixe des demandes « photo seule » : créé à la première demande. */
  private async articleEnPhoto(): Promise<string> {
    await this.db.insert(produits).values({ nom: ARTICLE_EN_PHOTO }).onConflictDoNothing();
    const [produit] = await this.db
      .select({ id: produits.id })
      .from(produits)
      .where(sql`lower(${produits.nom}) = lower(${ARTICLE_EN_PHOTO})`);
    return produit.id;
  }

  private async trouver(moi: Vendeur, id: string): Promise<Demande> {
    const [demande] = await this.db.select().from(demandes).where(eq(demandes.id, id));
    if (!demande) throw new NotFoundException('Demande introuvable');
    if (demande.vendeurId !== moi.id) throw new ConflictException('Identifiant de demande déjà utilisé');
    return demande;
  }
}

function idDiffusion(demandeId: string): string {
  return `diffusion-${demandeId}`;
}

function demandeDto(d: Demande) {
  return {
    id: d.id,
    produitId: d.produitId,
    diffuseeAuReseau: d.diffuseeAuReseau,
    statut: d.statut,
    photoArticle: d.photoArticle,
    creeLe: d.creeLe,
  };
}

function codeErreur(error: unknown): string | undefined {
  for (let e = error as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code) return e.code;
  }
  return undefined;
}
