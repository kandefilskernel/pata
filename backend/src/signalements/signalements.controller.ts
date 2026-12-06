import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Throttle } from '@nestjs/throttler';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { motifSignalement, signalements, vendeurs, type Vendeur } from '../db/schema.js';

const signalerSchema = z.discriminatedUnion('cible', [
  z.object({
    cible: z.literal('photo'),
    photoUrl: z.string().regex(/^\/fichiers\/[\w-]+\.(jpg|png|webp)$/, 'Photo inconnue'),
    motif: z.enum(motifSignalement.enumValues),
    commentaire: z.string().trim().max(300).optional(),
  }),
  z.object({
    cible: z.literal('vendeur'),
    vendeurId: z.uuid(),
    motif: z.enum(motifSignalement.enumValues),
    commentaire: z.string().trim().max(300).optional(),
  }),
]);

/**
 * « Signaler » dans l'application : une photo choquante, un vendeur malhonnête. L'équipe Pata
 * traite les signalements dans l'administration. Signaler deux fois la même chose ne compte qu'une fois.
 */
@Controller('signalements')
export class SignalementsController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60 * 60_000 } })
  async signaler(@CurrentUser() moi: Vendeur, @Body({ schema: signalerSchema }) body: z.infer<typeof signalerSchema>) {
    const vendeurId = body.cible === 'photo' ? await this.proprietaire(body.photoUrl) : await this.vendeurExistant(body.vendeurId);
    if (vendeurId === moi.id) throw new BadRequestException('Vous ne pouvez pas vous signaler vous-même');
    await this.db
      .insert(signalements)
      .values({
        auteurId: moi.id,
        cible: body.cible,
        photoUrl: body.cible === 'photo' ? body.photoUrl : null,
        vendeurId,
        motif: body.motif,
        commentaire: body.commentaire || null,
      })
      .onConflictDoNothing();
    return { recu: true };
  }

  /** À qui est cette photo : article en stock, article demandé ou étal. */
  private async proprietaire(url: string): Promise<string> {
    const resultat = (await this.db.execute(sql`
      select vendeur_id as id from stocks where photo = ${url}
      union all select vendeur_id from demandes where photo_article = ${url}
      union all select id from vendeurs where photo_etal = ${url}
      limit 1`)) as unknown as { rows: { id: string }[] };
    const id = resultat.rows[0]?.id;
    if (!id) throw new NotFoundException('Photo introuvable');
    return id;
  }

  private async vendeurExistant(id: string): Promise<string> {
    const [vendeur] = await this.db.select({ id: vendeurs.id }).from(vendeurs).where(eq(vendeurs.id, id));
    if (!vendeur) throw new NotFoundException('Vendeur introuvable');
    return vendeur.id;
  }
}
