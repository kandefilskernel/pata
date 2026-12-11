import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { aliasedTable, and, asc, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { argent } from '../carnet/devise.js';
import type { Database } from '../db/database.js';
import { likelembas, remisesPot, statutRemise, vendeurs, type Vendeur } from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard } from './permissions.js';

const listeSchema = pageSchema.extend({
  // Par défaut : ce qui attend une réponse ou un désaccord (c'est là que l'équipe agit).
  statut: z.enum(statutRemise.enumValues).default('contestee'),
});
const trancherSchema = z.object({
  decision: z.enum(['valider', 'rejeter']),
  note: z.string().trim().min(3).max(500),
});

const beneficiaires = aliasedTable(vendeurs, 'beneficiaires');
const remetteurs = aliasedTable(vendeurs, 'remetteurs');

/**
 * Pots de tontine : quand un bénéficiaire ne confirme pas (ou conteste) la remise de son pot, le groupe est
 * bloqué. L'équipe Pata, qui n'est partie prenante ni de l'un ni de l'autre, tranche après avoir écouté les deux.
 */
@Controller('admin')
@UseGuards(PermissionGuard)
export class AdminRemisesController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly journal: JournalService,
  ) {}

  @Get('remises')
  @Exige('voir')
  async lister(@Query({ schema: listeSchema }) query: z.infer<typeof listeSchema>) {
    const filtre = eq(remisesPot.statut, query.statut);
    const [elements, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: remisesPot.id,
          likelembaId: remisesPot.likelembaId,
          groupe: likelembas.nom,
          tour: remisesPot.tour,
          beneficiaireId: remisesPot.beneficiaireId,
          beneficiaire: beneficiaires.nom,
          remetteurId: remisesPot.remetteurId,
          remetteur: remetteurs.nom,
          montant: remisesPot.montant,
          devise: remisesPot.devise,
          mode: remisesPot.mode,
          operateur: remisesPot.operateur,
          referenceTransaction: remisesPot.referenceTransaction,
          statut: remisesPot.statut,
          motifLitige: remisesPot.motifLitige,
          trancheLe: remisesPot.trancheLe,
          recueLe: remisesPot.recueLe,
          creeLe: remisesPot.creeLe,
        })
        .from(remisesPot)
        .innerJoin(likelembas, eq(likelembas.id, remisesPot.likelembaId))
        .innerJoin(beneficiaires, eq(beneficiaires.id, remisesPot.beneficiaireId))
        .innerJoin(remetteurs, eq(remetteurs.id, remisesPot.remetteurId))
        .where(filtre)
        .orderBy(query.statut === 'recue' ? desc(remisesPot.recueLe) : asc(remisesPot.creeLe), asc(remisesPot.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db.select({ total: count() }).from(remisesPot).where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  /**
   * valider : l'équipe estime que le pot a bien été remis : le tour est clos et le groupe repart.
   * rejeter : la remise n'est pas prouvée : l'organisatrice doit la redéclarer avec une autre preuve.
   */
  @Post('remises/:id/trancher')
  @Exige('moderer')
  @HttpCode(200)
  async trancher(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: trancherSchema }) body: z.infer<typeof trancherSchema>,
  ) {
    const remise = await this.db.transaction(async (tx) => {
      const [existante] = await tx.select().from(remisesPot).where(eq(remisesPot.id, id));
      if (!existante) throw new NotFoundException('Remise introuvable');
      if (existante.statut === 'recue') throw new ConflictException('Ce pot est déjà confirmé');
      const valider = body.decision === 'valider';
      const [change] = await tx
        .update(remisesPot)
        .set({
          statut: valider ? 'recue' : 'contestee',
          recueLe: valider ? new Date() : null,
          motifLitige: valider ? null : body.note,
          trancheParId: moi.id,
          trancheLe: new Date(),
        })
        .where(and(eq(remisesPot.id, id), eq(remisesPot.statut, existante.statut)))
        .returning();
      if (!change) throw new ConflictException('Cette remise vient d’être traitée : rechargez');
      await this.journal.noter(
        moi.id,
        { action: `remise.${body.decision}`, cibleType: 'remise_pot', cibleId: id, details: { likelembaId: change.likelembaId, tour: change.tour, note: body.note } },
        tx,
      );
      return change;
    });

    const [likelemba] = await this.db.select({ nom: likelembas.nom }).from(likelembas).where(eq(likelembas.id, remise.likelembaId));
    const somme = argent(remise.montant, remise.devise);
    await this.file.add(
      MESSAGE.infoLikelemba,
      {
        likelembaId: remise.likelembaId,
        vendeurIds: [remise.beneficiaireId, remise.remetteurId],
        titre: `Tontine « ${likelemba?.nom ?? ''} »`,
        corps:
          body.decision === 'valider'
            ? `L’équipe Pata a clos le pot du tour ${remise.tour} (${somme}) : le groupe peut continuer.`
            : `L’équipe Pata n’a pas pu confirmer la remise du pot du tour ${remise.tour} (${somme}). L’organisatrice doit la redéclarer avec une preuve.`,
      },
      { ...OPTIONS_TRAVAIL, jobId: `remise-pot-${id}-equipe-${body.decision}-${Date.now()}` },
    );
    return remise;
  }
}
