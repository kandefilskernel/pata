import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Put,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import { cotisations, likelembas, membresLikelemba, vendeurs, type Likelemba, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { position } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';

const MEMBRES_MAX = 30;

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone (renvoi sans doublon)
  nom: z.string().trim().min(1).max(60),
  montant: z.number().int().positive().max(100_000_000),
  frequence: z.enum(['jour', 'semaine', 'mois']),
  debut: z.iso.date(),
  // Tous les membres, moi compris, dans l'ordre où ils reçoivent.
  membres: z.array(z.uuid()).min(2).max(MEMBRES_MAX),
});
const cotisationSchema = z.object({
  vendeurId: z.uuid(),
  tour: z.number().int().min(1).max(MEMBRES_MAX),
  paye: z.boolean(), // false : corriger une erreur
});

/**
 * Likelemba (tontine), ajout du 4 décembre 2026. L'organisatrice crée le groupe avec des collègues
 * de son marché et note qui a cotisé ; chaque membre voit où en est le tour et qui reçoit.
 * L'argent passe de main en main : Pata ne le touche pas.
 */
@Controller('likelembas')
export class LikelembasController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly reputation: ReputationService,
  ) {}

  /** Les likelembas dont je suis membre. */
  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const ids = await this.db
      .select({ id: membresLikelemba.likelembaId })
      .from(membresLikelemba)
      .where(eq(membresLikelemba.vendeurId, moi.id));
    return this.details(moi, ids.map((l) => l.id));
  }

  @Post()
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (!moi.reseauActif || !moi.marcheId) throw new ForbiddenException('Activez le réseau pour créer une likelemba');
    if (new Set(body.membres).size !== body.membres.length) throw new BadRequestException('Un membre est en double');
    if (!body.membres.includes(moi.id)) throw new BadRequestException('Vous devez faire partie de la likelemba');
    if (body.debut < jourLocal()) throw new BadRequestException('Le premier tour est déjà passé');
    const autres = body.membres.filter((id) => id !== moi.id);
    const trouves = await this.db
      .select({ id: vendeurs.id })
      .from(vendeurs)
      .where(
        and(
          inArray(vendeurs.id, autres),
          eq(vendeurs.marcheId, moi.marcheId),
          eq(vendeurs.reseauActif, true),
          eq(vendeurs.suspendu, false),
        ),
      );
    if (trouves.length !== autres.length) throw new NotFoundException('Un collègue est introuvable dans votre réseau');

    const cree = await this.db.transaction(async (tx) => {
      const [ligne] = await tx
        .insert(likelembas)
        .values({ id: body.id, nom: body.nom, createurId: moi.id, montant: body.montant, frequence: body.frequence, debut: body.debut })
        .onConflictDoNothing({ target: likelembas.id })
        .returning({ id: likelembas.id });
      if (!ligne) return false; // renvoi : déjà créée
      await tx
        .insert(membresLikelemba)
        .values(body.membres.map((vendeurId, i) => ({ likelembaId: body.id, vendeurId, ordre: i + 1 })));
      return true;
    });
    const [likelemba] = await this.db.select().from(likelembas).where(eq(likelembas.id, body.id));
    if (likelemba.createurId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');
    if (cree) {
      await this.file.add(MESSAGE.likelemba, { likelembaId: body.id }, { ...OPTIONS_TRAVAIL, jobId: `likelemba-${body.id}` });
    }
    return (await this.details(moi, [body.id]))[0];
  }

  /** L'organisatrice note qu'un membre a cotisé pour un tour (ou corrige). */
  @Put(':id/cotisations')
  async cotiser(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: cotisationSchema }) body: z.infer<typeof cotisationSchema>,
  ) {
    const likelemba = await this.organisee(id, moi);
    const membres = await this.db.select().from(membresLikelemba).where(eq(membresLikelemba.likelembaId, id));
    if (!membres.some((m) => m.vendeurId === body.vendeurId)) throw new NotFoundException('Ce vendeur n’est pas membre');
    if (body.tour > membres.length) throw new BadRequestException(`Il y a seulement ${membres.length} tours`);
    if (body.paye) {
      await this.db
        .insert(cotisations)
        .values({ likelembaId: id, tour: body.tour, vendeurId: body.vendeurId })
        .onConflictDoNothing();
    } else {
      await this.db
        .delete(cotisations)
        .where(and(eq(cotisations.likelembaId, id), eq(cotisations.tour, body.tour), eq(cotisations.vendeurId, body.vendeurId)));
    }
    return (await this.details(moi, [likelemba.id]))[0];
  }

  /** L'organisatrice arrête la likelemba (erreur, groupe dissous). */
  @Delete(':id')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.organisee(id, moi);
    await this.db.delete(likelembas).where(and(eq(likelembas.id, id), eq(likelembas.createurId, moi.id)));
  }

  private async organisee(id: string, moi: Vendeur): Promise<Likelemba> {
    const [likelemba] = await this.db.select().from(likelembas).where(eq(likelembas.id, id));
    if (!likelemba) throw new NotFoundException('Likelemba introuvable');
    if (likelemba.createurId !== moi.id) throw new ForbiddenException('Seule l’organisatrice peut faire ça');
    return likelemba;
  }

  /** Chaque likelemba avec ses membres dans l'ordre, le tour en cours et qui a cotisé. */
  private async details(moi: Vendeur, ids: string[]) {
    if (ids.length === 0) return [];
    const liste = await this.db.select().from(likelembas).where(inArray(likelembas.id, ids));
    const membres = await this.db
      .select({ membre: membresLikelemba, vendeur: vendeurs })
      .from(membresLikelemba)
      .innerJoin(vendeurs, eq(vendeurs.id, membresLikelemba.vendeurId))
      .where(inArray(membresLikelemba.likelembaId, ids))
      .orderBy(asc(membresLikelemba.ordre));
    const payes = await this.db.select().from(cotisations).where(inArray(cotisations.likelembaId, ids));
    const reputations = await this.reputation.de([...new Set(membres.map((m) => m.vendeur.id))]);
    const aujourdhui = jourLocal();

    return liste
      .map((l) => {
        const siens = membres.filter((m) => m.membre.likelembaId === l.id);
        const pos = position(l.debut, l.frequence, siens.length, aujourdhui);
        const tourAffiche = Math.max(pos.tour, 1);
        const aCotise = (vendeurId: string, tour: number) =>
          payes.some((p) => p.likelembaId === l.id && p.vendeurId === vendeurId && p.tour === tour);
        const beneficiaire = siens.find((m) => m.membre.ordre === tourAffiche);
        return {
          id: l.id,
          nom: l.nom,
          montant: l.montant,
          frequence: l.frequence,
          debut: l.debut,
          jeSuisOrganisatrice: l.createurId === moi.id,
          organisatrice: siens.find((m) => m.vendeur.id === l.createurId)?.vendeur.nom ?? null,
          // Ce que reçoit le bénéficiaire à chaque tour : la cotisation de chaque membre.
          cagnotte: l.montant * siens.length,
          tour: pos.tour,
          terminee: pos.terminee,
          jourTour: pos.jourTour,
          jourSuivant: pos.jourSuivant,
          beneficiaire: beneficiaire ? collegueDto(beneficiaire.vendeur, reputations.get(beneficiaire.vendeur.id)) : null,
          cotisesCeTour: siens.filter((m) => aCotise(m.vendeur.id, tourAffiche)).length,
          membres: siens.map((m) => ({
            ...collegueDto(m.vendeur, reputations.get(m.vendeur.id)),
            ordre: m.membre.ordre,
            moi: m.vendeur.id === moi.id,
            aCotise: aCotise(m.vendeur.id, tourAffiche),
            // Tours passés sans cotisation, pour que l'organisatrice relance.
            toursEnRetard: Array.from({ length: Math.max(tourAffiche - 1, 0) }, (_, i) => i + 1).filter(
              (t) => !aCotise(m.vendeur.id, t),
            ),
          })),
          creeLe: l.creeLe,
        };
      })
      .sort((a, b) => Number(a.terminee) - Number(b.terminee) || b.creeLe.getTime() - a.creeLe.getTime());
  }
}
