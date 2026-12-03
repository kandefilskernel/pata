import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { and, asc, desc, eq, exists, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  commandesGroupees,
  marches,
  participations,
  produits,
  vendeurs,
  type CommandeGroupee,
  type Vendeur,
} from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';

const grossistes = alias(vendeurs, 'grossistes');
const marchesGrossistes = alias(marches, 'marches_grossistes');
const DUREE_MAX_MS = 30 * 24 * 60 * 60_000;

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone
  produitId: z.uuid(),
  grossisteId: z.uuid(),
  dateLimite: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
  quantite: z.number().int().positive().max(100_000),
});
const participerSchema = z.object({ quantite: z.number().int().min(0).max(100_000) }); // 0 : je me retire
const prixSchema = z.object({ prixUnitaire: z.number().int().positive().max(100_000_000) });

/**
 * Commandes groupées auprès des grossistes (section 5.3). Pata note qui commande quoi et prévient
 * chacun ; le paiement se fait directement avec le grossiste, hors de Pata (section 8).
 */
@Controller()
export class CommandesController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
  ) {}

  /** Grossistes de ma ville, à qui adresser une commande groupée. */
  @Get('grossistes')
  async grossistes(@CurrentUser() moi: Vendeur) {
    const ville = await this.villeDe(moi);
    const lignes = await this.db
      .select({ grossiste: vendeurs })
      .from(vendeurs)
      .innerJoin(marches, eq(marches.id, vendeurs.marcheId))
      .where(and(eq(vendeurs.role, 'grossiste'), eq(vendeurs.suspendu, false), sql`lower(${marches.ville}) = lower(${ville})`))
      .orderBy(asc(vendeurs.nom));
    return lignes.map((l) => collegueDto(l.grossiste));
  }

  @Post('commandes')
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (!moi.reseauActif || !moi.marcheId) throw new ForbiddenException('Activez le réseau pour lancer une commande groupée');
    const maintenant = Date.now();
    if (body.dateLimite.getTime() <= maintenant || body.dateLimite.getTime() > maintenant + DUREE_MAX_MS) {
      throw new BadRequestException('La date limite doit être dans les 30 prochains jours');
    }
    const ville = await this.villeDe(moi);
    const [grossiste] = await this.db
      .select({ id: vendeurs.id })
      .from(vendeurs)
      .innerJoin(marches, eq(marches.id, vendeurs.marcheId))
      .where(
        and(
          eq(vendeurs.id, body.grossisteId),
          eq(vendeurs.role, 'grossiste'),
          eq(vendeurs.suspendu, false),
          sql`lower(${marches.ville}) = lower(${ville})`,
        ),
      );
    if (!grossiste) throw new NotFoundException('Grossiste introuvable dans votre ville');

    const commande = await this.db.transaction(async (tx) => {
      await tx
        .insert(commandesGroupees)
        .values({
          id: body.id,
          marcheId: moi.marcheId!,
          createurId: moi.id,
          grossisteId: body.grossisteId,
          produitId: body.produitId,
          dateLimite: body.dateLimite,
        })
        .onConflictDoNothing({ target: commandesGroupees.id });
      const [ligne] = await tx.select().from(commandesGroupees).where(eq(commandesGroupees.id, body.id));
      if (ligne.createurId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');
      await tx
        .insert(participations)
        .values({ commandeId: body.id, vendeurId: moi.id, quantite: body.quantite })
        .onConflictDoNothing();
      return ligne;
    }).catch((error: unknown) => {
      if (codeErreur(error) === '23503') throw new NotFoundException('Produit inconnu');
      throw error;
    });

    await this.prevenir(MESSAGE.commandeOuverte, commande.id);
    return (await this.details(moi, [commande.id]))[0];
  }

  /** Vendeur : les commandes ouvertes de mon marché et les miennes. Grossiste : celles qui lui sont adressées. */
  @Get('commandes')
  async lister(@CurrentUser() moi: Vendeur) {
    const filtre =
      moi.role === 'grossiste'
        ? eq(commandesGroupees.grossisteId, moi.id)
        : or(
            and(eq(commandesGroupees.marcheId, moi.marcheId ?? sql`null`), eq(commandesGroupees.statut, 'ouverte')),
            exists(
              this.db
                .select({ un: sql`1` })
                .from(participations)
                .where(and(eq(participations.commandeId, commandesGroupees.id), eq(participations.vendeurId, moi.id))),
            ),
          );
    const ids = await this.db
      .select({ id: commandesGroupees.id })
      .from(commandesGroupees)
      .where(filtre)
      .orderBy(sql`${commandesGroupees.statut} <> 'ouverte'`, desc(commandesGroupees.creeLe))
      .limit(50);
    return this.details(moi, ids.map((l) => l.id));
  }

  /** Je me joins (ou je change ma quantité, ou je me retire avec 0) tant que la commande est ouverte. */
  @Put('commandes/:id/participation')
  async participer(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: participerSchema }) { quantite }: z.infer<typeof participerSchema>,
  ) {
    const commande = await this.trouver(id);
    if (commande.marcheId !== moi.marcheId || !moi.reseauActif) throw new NotFoundException('Commande introuvable');
    if (commande.statut !== 'ouverte' || commande.dateLimite.getTime() <= Date.now()) {
      throw new ConflictException('La commande est fermée');
    }
    if (quantite === 0) {
      if (commande.createurId === moi.id) throw new BadRequestException('Annulez la commande plutôt que de vous retirer');
      await this.db
        .delete(participations)
        .where(and(eq(participations.commandeId, id), eq(participations.vendeurId, moi.id)));
    } else {
      await this.db
        .insert(participations)
        .values({ commandeId: id, vendeurId: moi.id, quantite })
        .onConflictDoUpdate({
          target: [participations.commandeId, participations.vendeurId],
          set: { quantite, misAJourLe: sql`now()` },
        });
    }
    return (await this.details(moi, [id]))[0];
  }

  /** Le vendeur qui a lancé la commande l'envoie au grossiste sans attendre la date limite. */
  @Post('commandes/:id/envoyer')
  @HttpCode(200)
  envoyer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    return this.changerStatut(moi, id, 'createur', ['ouverte'], { statut: 'envoyee' }, MESSAGE.commandeEnvoyee);
  }

  @Post('commandes/:id/annuler')
  @HttpCode(200)
  annuler(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    return this.changerStatut(moi, id, 'createur', ['ouverte'], { statut: 'annulee' }, MESSAGE.commandeAnnulee);
  }

  /** Le grossiste annonce son prix par unité. */
  @Post('commandes/:id/prix')
  @HttpCode(200)
  prix(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: prixSchema }) body: z.infer<typeof prixSchema>,
  ) {
    return this.changerStatut(moi, id, 'grossiste', ['ouverte', 'envoyee'], { prixUnitaire: body.prixUnitaire }, MESSAGE.commandePrix);
  }

  @Post('commandes/:id/livree')
  @HttpCode(200)
  livree(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    return this.changerStatut(moi, id, 'grossiste', ['envoyee'], { statut: 'livree' }, MESSAGE.commandeLivree);
  }

  private async changerStatut(
    moi: Vendeur,
    id: string,
    qui: 'createur' | 'grossiste',
    statutsPermis: CommandeGroupee['statut'][],
    changements: Partial<Pick<CommandeGroupee, 'statut' | 'prixUnitaire'>>,
    message: string,
  ) {
    const [commande] = await this.db
      .update(commandesGroupees)
      .set(changements)
      .where(
        and(
          eq(commandesGroupees.id, id),
          eq(qui === 'createur' ? commandesGroupees.createurId : commandesGroupees.grossisteId, moi.id),
          inArray(commandesGroupees.statut, statutsPermis),
        ),
      )
      .returning();
    if (!commande) {
      const existante = await this.trouver(id);
      const autorise = qui === 'createur' ? existante.createurId === moi.id : existante.grossisteId === moi.id;
      if (!autorise) throw new NotFoundException('Commande introuvable');
      throw new ConflictException('Impossible à cette étape de la commande');
    }
    await this.prevenir(message, id, `${message}-${id}-${changements.statut ?? changements.prixUnitaire}`);
    return (await this.details(moi, [id]))[0];
  }

  /** Une commande lisible : produit, grossiste, total, et la liste des participants pour ceux qui en ont besoin. */
  private async details(moi: Vendeur, ids: string[]) {
    if (ids.length === 0) return [];
    const lignes = await this.db
      .select({
        commande: commandesGroupees,
        produit: produits,
        grossiste: grossistes,
        marche: marches.nom,
        marcheGrossiste: marchesGrossistes.nom,
        createur: vendeurs,
      })
      .from(commandesGroupees)
      .innerJoin(produits, eq(produits.id, commandesGroupees.produitId))
      .innerJoin(grossistes, eq(grossistes.id, commandesGroupees.grossisteId))
      .innerJoin(marches, eq(marches.id, commandesGroupees.marcheId))
      .leftJoin(marchesGrossistes, eq(marchesGrossistes.id, grossistes.marcheId))
      .innerJoin(vendeurs, eq(vendeurs.id, commandesGroupees.createurId))
      .where(inArray(commandesGroupees.id, ids));
    const parts = await this.db
      .select({ participation: participations, vendeur: vendeurs })
      .from(participations)
      .innerJoin(vendeurs, eq(vendeurs.id, participations.vendeurId))
      .where(inArray(participations.commandeId, ids))
      .orderBy(asc(vendeurs.emplacement));

    const ordre = new Map(ids.map((id, i) => [id, i]));
    return lignes
      .sort((a, b) => ordre.get(a.commande.id)! - ordre.get(b.commande.id)!)
      .map(({ commande, produit, grossiste, marche, createur }) => {
        const siens = parts.filter((p) => p.participation.commandeId === commande.id);
        const total = siens.reduce((s, p) => s + p.participation.quantite, 0);
        const estGrossiste = commande.grossisteId === moi.id;
        const estCreateur = commande.createurId === moi.id;
        return {
          id: commande.id,
          statut: commande.statut,
          dateLimite: commande.dateLimite,
          prixUnitaire: commande.prixUnitaire,
          produit,
          marche,
          grossiste: collegueDto(grossiste),
          createur: { id: createur.id, nom: createur.nom, emplacement: createur.emplacement },
          totalQuantite: total,
          participants: siens.length,
          maQuantite: siens.find((p) => p.vendeur.id === moi.id)?.participation.quantite ?? 0,
          suisCreateur: estCreateur,
          suisGrossiste: estGrossiste,
          // Qui commande quoi : utile au grossiste (livraison) et à celui qui organise.
          detail:
            estGrossiste || estCreateur
              ? siens.map((p) => ({
                  nom: p.vendeur.nom,
                  emplacement: p.vendeur.emplacement,
                  telephone: p.vendeur.telephone,
                  quantite: p.participation.quantite,
                }))
              : null,
        };
      });
  }

  private async trouver(id: string): Promise<CommandeGroupee> {
    const [commande] = await this.db.select().from(commandesGroupees).where(eq(commandesGroupees.id, id));
    if (!commande) throw new NotFoundException('Commande introuvable');
    return commande;
  }

  private async villeDe(moi: Vendeur): Promise<string> {
    if (!moi.marcheId) throw new ForbiddenException('Choisissez votre marché dans votre profil');
    const [marche] = await this.db.select({ ville: marches.ville }).from(marches).where(eq(marches.id, moi.marcheId));
    return marche.ville;
  }

  private prevenir(message: string, commandeId: string, jobId = `${message}-${commandeId}`) {
    return this.file.add(message, { commandeId }, { ...OPTIONS_TRAVAIL, jobId });
  }
}

function codeErreur(error: unknown): string | undefined {
  for (let e = error as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code) return e.code;
  }
  return undefined;
}

