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
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  cotisations,
  echangesTour,
  likelembas,
  membresLikelemba,
  OBJECTIFS_LIKELEMBA,
  remplacementsLikelemba,
  sortiesCaisseSociale,
  toursLikelemba,
  vendeurs,
  type Likelemba,
  type Vendeur,
} from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL, type TravailInfoLikelemba } from '../notifications/files.js';
import { argent } from './devise.js';
import { position } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';
import { partsDesTours, tirerOrdre, Tours } from './likelemba-regles.js';
import { LikelembasService } from './likelembas.service.js';

const MEMBRES_MAX = 30;

const creerSchema = z.object({
  id: z.uuid(), // créé par le téléphone (renvoi sans doublon)
  nom: z.string().trim().min(1).max(60),
  montant: z.number().int().positive().max(100_000_000),
  devise: z.enum(['CDF', 'USD']).default('CDF'),
  // Règles du groupe : chaque membre les accepte avant de pouvoir déclarer un paiement.
  regles: z.string().trim().max(2000).optional(),
  frequence: z.enum(['jour', 'semaine', 'mois']),
  debut: z.iso.date(),
  // Tous les membres, moi compris, dans l'ordre où ils reçoivent (une part chacun).
  membres: z.array(z.uuid()).min(2).max(MEMBRES_MAX).optional(),
  // Ou bien qui reçoit à chaque tour : [[Rose], [Neema, Furaha], [Rose]] = Rose a deux parts,
  // Neema et Furaha une demi-part chacune (elles partagent le tour 2).
  tours: z.array(z.array(z.uuid()).min(1).max(2)).min(2).max(MEMBRES_MAX).optional(),
  // Le serveur tire l'ordre au sort : l'ordre envoyé ne compte plus.
  tirage: z.boolean().default(false),
  amendeParJour: z.number().int().positive().max(100_000_000).nullable().optional(),
  caisseSociale: z.number().int().positive().max(100_000_000).nullable().optional(),
  // Nouveau cycle d'une likelemba terminée que j'organisais.
  precedenteId: z.uuid().optional(),
});
const echangeSchema = z.object({
  avecId: z.uuid(),
  // Avec deux parts on a deux tours : lequel échanger (par défaut le prochain de chacun).
  monTour: z.number().int().min(1).max(MEMBRES_MAX).optional(),
  sonTour: z.number().int().min(1).max(MEMBRES_MAX).optional(),
  motif: z.string().trim().max(200).optional(),
});
const reponseEchangeSchema = z.object({ accepte: z.boolean() });
const remplacerSchema = z.object({ sortantId: z.uuid(), remplacanteId: z.uuid() });
const sortieSchema = z.object({
  beneficiaireId: z.uuid(),
  montant: z.number().int().positive().max(100_000_000),
  motif: z.string().trim().min(1).max(200),
});
const moiSchema = z.object({
  operateur: z.enum(['mpesa', 'airtel', 'orange']).nullable().optional(),
  numeroMobile: z
    .string()
    .trim()
    .regex(/^\+?\d{9,15}$/, 'Numéro invalide')
    .nullable()
    .optional(),
  accepteRegles: z.literal(true).optional(),
  // Mon but dans cette tontine (null : l'effacer).
  objectif: z.enum(OBJECTIFS_LIKELEMBA).nullable().optional(),
});
const cotisationSchema = z.object({
  vendeurId: z.uuid(),
  tour: z.number().int().min(1).max(MEMBRES_MAX),
  paye: z.boolean(), // false : corriger une erreur
});

/**
 * Likelemba (tontine), ajout du 4 décembre 2026. L'organisatrice crée le groupe avec des collègues
 * de son marché et note qui a cotisé ; chaque membre voit où en est le tour et qui reçoit.
 * L'argent passe de main en main ou par Mobile Money : Pata ne le touche jamais (voir paiements-likelemba.controller).
 */
@Controller('likelembas')
export class LikelembasController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly likelembas: LikelembasService,
  ) {}

  /** Les likelembas dont je suis membre. */
  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const ids = await this.db
      .select({ id: membresLikelemba.likelembaId })
      .from(membresLikelemba)
      .where(eq(membresLikelemba.vendeurId, moi.id));
    return this.likelembas.details(moi, ids.map((l) => l.id));
  }

  /** Mon score de tontine : mes cotisations, à l'heure ou en retard, dans toutes mes tontines. */
  @Get('score')
  async monScore(@CurrentUser() moi: Vendeur) {
    return (await this.likelembas.fiabilites([moi.id])).get(moi.id)!;
  }

  @Post()
  async creer(@CurrentUser() moi: Vendeur, @Body({ schema: creerSchema }) body: z.infer<typeof creerSchema>) {
    if (!moi.reseauActif || !moi.marcheId) throw new ForbiddenException('Activez le réseau pour créer une tontine');
    if (!body.tours && body.membres && new Set(body.membres).size !== body.membres.length) {
      throw new BadRequestException('Un membre est en double');
    }
    const toursVoulus = body.tours ?? body.membres?.map((id) => [id]);
    if (!toursVoulus) throw new BadRequestException('Choisissez les membres');
    let parts: Map<string, number>;
    try {
      parts = partsDesTours(toursVoulus);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const membres = [...parts.keys()];
    if (membres.length < 2 || membres.length > MEMBRES_MAX) throw new BadRequestException('De 2 à 30 membres');
    if (!membres.includes(moi.id)) throw new BadRequestException('Vous devez faire partie de la tontine');
    // Une demi-part cotise la moitié : il faut une cotisation (et une caisse) qui se coupe en deux.
    if ([...parts.values()].includes(1) && (body.montant % 2 !== 0 || (body.caisseSociale ?? 0) % 2 !== 0)) {
      throw new BadRequestException('Avec des demi-parts, la cotisation doit pouvoir se couper en deux');
    }
    if (body.debut < jourLocal()) throw new BadRequestException('Le premier tour est déjà passé');
    const autres = membres.filter((id) => id !== moi.id);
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

    let cycle = 1;
    if (body.precedenteId) {
      const precedente = await this.likelembas.organisee(body.precedenteId, moi);
      const toursAvant = await this.likelembas.tours(precedente.id);
      if (!position(precedente.debut, precedente.frequence, toursAvant.nombre, jourLocal()).terminee) {
        throw new BadRequestException('Le cycle d’avant n’est pas fini');
      }
      cycle = precedente.cycle + 1;
    }
    const ordre = body.tirage ? tirerOrdre(toursVoulus) : toursVoulus;

    const cree = await this.db.transaction(async (tx) => {
      const [ligne] = await tx
        .insert(likelembas)
        .values({
          id: body.id,
          nom: body.nom,
          createurId: moi.id,
          montant: body.montant,
          devise: body.devise,
          regles: body.regles || null,
          frequence: body.frequence,
          debut: body.debut,
          ordreTire: body.tirage,
          amendeParJour: body.amendeParJour ?? null,
          caisseSociale: body.caisseSociale ?? null,
          precedenteId: body.precedenteId ?? null,
          cycle,
        })
        .onConflictDoNothing({ target: likelembas.id })
        .returning({ id: likelembas.id });
      if (!ligne) return false; // renvoi : déjà créée
      await tx.insert(membresLikelemba).values(
        membres.map((vendeurId) => ({
          likelembaId: body.id,
          vendeurId,
          ordre: ordre.findIndex((qui) => qui.includes(vendeurId)) + 1, // son premier tour
          demiParts: parts.get(vendeurId)!,
          // L'organisatrice a écrit les règles : elle les accepte en créant le groupe.
          reglesAccepteesLe: vendeurId === moi.id ? new Date() : null,
        })),
      );
      await tx
        .insert(toursLikelemba)
        .values(ordre.flatMap((qui, i) => qui.map((vendeurId) => ({ likelembaId: body.id, tour: i + 1, vendeurId }))));
      return true;
    });
    const [likelemba] = await this.db.select().from(likelembas).where(eq(likelembas.id, body.id));
    if (likelemba.createurId !== moi.id) throw new ConflictException('Identifiant déjà utilisé');
    if (cree) {
      await this.file.add(MESSAGE.likelemba, { likelembaId: body.id }, { ...OPTIONS_TRAVAIL, jobId: `likelemba-${body.id}` });
    }
    return (await this.likelembas.details(moi, [body.id]))[0];
  }

  /** Mon numéro pour recevoir (Mobile Money), et « J'accepte les règles du groupe ». */
  @Put(':id/moi')
  async modifierMoi(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: moiSchema }) body: z.infer<typeof moiSchema>,
  ) {
    await this.likelembas.membres(id, moi);
    const changements: Partial<typeof membresLikelemba.$inferInsert> = {};
    if (body.operateur !== undefined) changements.operateur = body.operateur;
    if (body.numeroMobile !== undefined) changements.numeroMobile = body.numeroMobile;
    if (body.objectif !== undefined) changements.objectif = body.objectif;
    if (Object.keys(changements).length > 0) {
      await this.db
        .update(membresLikelemba)
        .set(changements)
        .where(and(eq(membresLikelemba.likelembaId, id), eq(membresLikelemba.vendeurId, moi.id)));
    }
    if (body.accepteRegles) {
      // Garde la première date d'acceptation.
      await this.db
        .update(membresLikelemba)
        .set({ reglesAccepteesLe: new Date() })
        .where(
          and(
            eq(membresLikelemba.likelembaId, id),
            eq(membresLikelemba.vendeurId, moi.id),
            isNull(membresLikelemba.reglesAccepteesLe),
          ),
        );
    }
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** L'organisatrice note qu'un membre a cotisé pour un tour (ou corrige). */
  @Put(':id/cotisations')
  async cotiser(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: cotisationSchema }) body: z.infer<typeof cotisationSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    const membres = await this.db.select().from(membresLikelemba).where(eq(membresLikelemba.likelembaId, id));
    if (!membres.some((m) => m.vendeurId === body.vendeurId)) throw new NotFoundException('Ce vendeur n’est pas membre');
    const nombre = (await this.likelembas.tours(id)).nombre;
    if (body.tour > nombre) throw new BadRequestException(`Il y a seulement ${nombre} tours`);
    if (body.paye) {
      const enAttente = await this.likelembas.potEnAttente(id, likelemba.createurId, body.tour);
      if (enAttente) {
        throw new ConflictException(`Le pot du tour ${enAttente.tour} n’est pas encore confirmé par ${enAttente.nom ?? 'son bénéficiaire'}`);
      }
      await this.db
        .insert(cotisations)
        .values({ likelembaId: id, tour: body.tour, vendeurId: body.vendeurId })
        .onConflictDoNothing();
    } else {
      await this.db
        .delete(cotisations)
        .where(and(eq(cotisations.likelembaId, id), eq(cotisations.tour, body.tour), eq(cotisations.vendeurId, body.vendeurId)));
    }
    return (await this.likelembas.details(moi, [likelemba.id]))[0];
  }

  /** Je demande à un autre membre d'échanger nos tours (aucun des deux n'a encore reçu). */
  @Post(':id/echanges')
  async demanderEchange(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: echangeSchema }) body: z.infer<typeof echangeSchema>,
  ) {
    const likelemba = await this.likelembas.charger(id);
    const membres = await this.likelembas.membres(id, moi);
    if (body.avecId === moi.id) throw new BadRequestException('Choisissez un autre membre');
    const autre = membres.find((m) => m.vendeurId === body.avecId);
    if (!autre) throw new NotFoundException('Ce vendeur n’est pas membre');
    const tours = await this.likelembas.tours(id);
    const tour = position(likelemba.debut, likelemba.frequence, tours.nombre, jourLocal()).tour;
    // Le tour de chacun : celui demandé, sinon son prochain tour pas encore passé.
    const tourDe = (vendeurId: string, voulu: number | undefined) =>
      voulu ?? tours.de(vendeurId).find((t) => t > tour);
    const monTour = tourDe(moi.id, body.monTour);
    const sonTour = tourDe(body.avecId, body.sonTour);
    if (monTour === undefined || sonTour === undefined || monTour <= tour || sonTour <= tour) {
      throw new BadRequestException('On ne peut échanger que des tours qui ne sont pas encore passés');
    }
    if (!tours.de(moi.id).includes(monTour) || !tours.de(body.avecId).includes(sonTour)) {
      throw new BadRequestException('Ce n’est pas son tour');
    }
    if (tours.qui(monTour).length > 1 || tours.qui(sonTour).length > 1 || monTour === sonTour) {
      throw new BadRequestException('Un tour partagé (demi-part) ne s’échange pas');
    }
    const [enAttente] = await this.db
      .select({ id: echangesTour.id })
      .from(echangesTour)
      .where(
        and(
          eq(echangesTour.likelembaId, id),
          eq(echangesTour.statut, 'en_attente'),
          or(
            inArray(echangesTour.demandeurId, [moi.id, body.avecId]),
            inArray(echangesTour.autreId, [moi.id, body.avecId]),
          ),
        ),
      );
    if (enAttente) throw new ConflictException('Un échange attend déjà une réponse');
    const [echange] = await this.db
      .insert(echangesTour)
      .values({
        likelembaId: id,
        demandeurId: moi.id,
        autreId: body.avecId,
        tourDemandeur: monTour,
        tourAutre: sonTour,
        motif: body.motif || null,
      })
      .returning();
    await this.prevenir(likelemba, [body.avecId], {
      titre: `${moi.nom} veut échanger son tour avec vous`,
      corps: `Tontine « ${likelemba.nom} » : son tour ${monTour}, votre tour ${sonTour}. Touchez pour répondre.`,
      cle: `echange-${echange.id}`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** L'autre membre accepte ou refuse l'échange ; accepté, les deux tours sont inversés. */
  @Post(':id/echanges/:eid/reponse')
  @HttpCode(200)
  async repondreEchange(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Param('eid', { schema: z.uuid() }) eid: string,
    @Body({ schema: reponseEchangeSchema }) body: z.infer<typeof reponseEchangeSchema>,
  ) {
    const likelemba = await this.likelembas.charger(id);
    await this.likelembas.membres(id, moi);
    const echange = await this.echangeEnAttente(id, eid);
    if (echange.autreId !== moi.id) throw new ForbiddenException('Seul le membre à qui on demande peut répondre');

    if (body.accepte) {
      await this.db.transaction(async (tx) => {
        // Verrouille les tours de la likelemba : deux réponses en même temps ne s'emmêlent pas.
        const lignes = await tx
          .select()
          .from(toursLikelemba)
          .where(eq(toursLikelemba.likelembaId, id))
          .for('update');
        const tours = new Tours(lignes);
        const tour = position(likelemba.debut, likelemba.frequence, tours.nombre, jourLocal()).tour;
        const { tourDemandeur: t1, tourAutre: t2 } = echange;
        if (
          t1 === null ||
          t2 === null ||
          t1 <= tour ||
          t2 <= tour ||
          tours.qui(t1).join() !== echange.demandeurId ||
          tours.qui(t2).join() !== echange.autreId
        ) {
          throw new BadRequestException('Un de ces tours est déjà passé ou a changé');
        }
        const ligne = (t: number, vendeurId: string) =>
          and(eq(toursLikelemba.likelembaId, id), eq(toursLikelemba.tour, t), eq(toursLikelemba.vendeurId, vendeurId));
        await tx.update(toursLikelemba).set({ vendeurId: echange.autreId }).where(ligne(t1, echange.demandeurId));
        await tx.update(toursLikelemba).set({ vendeurId: echange.demandeurId }).where(ligne(t2, echange.autreId));
        await this.premierTour(tx, id, [echange.demandeurId, echange.autreId]);
        await tx
          .update(echangesTour)
          .set({ statut: 'accepte', reponduLe: new Date() })
          .where(and(eq(echangesTour.id, eid), eq(echangesTour.statut, 'en_attente')));
      });
    } else {
      await this.db
        .update(echangesTour)
        .set({ statut: 'refuse', reponduLe: new Date() })
        .where(and(eq(echangesTour.id, eid), eq(echangesTour.statut, 'en_attente')));
    }
    await this.prevenir(likelemba, [echange.demandeurId], {
      titre: body.accepte
        ? `${moi.nom} a accepté d’échanger son tour avec vous`
        : `${moi.nom} n’a pas accepté l’échange de tour`,
      corps: `Tontine « ${likelemba.nom} ». Touchez pour voir les tours.`,
      cle: `echange-${eid}-reponse`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** Celui qui a demandé l'échange le retire avant la réponse. */
  @Post(':id/echanges/:eid/annuler')
  @HttpCode(200)
  async annulerEchange(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Param('eid', { schema: z.uuid() }) eid: string,
  ) {
    await this.likelembas.membres(id, moi);
    const echange = await this.echangeEnAttente(id, eid);
    if (echange.demandeurId !== moi.id) throw new ForbiddenException('Seul celui qui a demandé peut annuler');
    await this.db
      .update(echangesTour)
      .set({ statut: 'annule', reponduLe: new Date() })
      .where(and(eq(echangesTour.id, eid), eq(echangesTour.statut, 'en_attente')));
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /**
   * L'organisatrice remplace un membre qui part (voyage, maladie) par une collègue du marché :
   * la nouvelle prend sa place, son tour et ce qu'il avait déjà cotisé. Seulement s'il n'a pas encore reçu.
   */
  @Post(':id/remplacer')
  @HttpCode(200)
  async remplacer(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: remplacerSchema }) body: z.infer<typeof remplacerSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    const membres = await this.likelembas.membres(id, moi);
    if (body.sortantId === moi.id) throw new BadRequestException('L’organisatrice ne peut pas se remplacer');
    const sortant = membres.find((m) => m.vendeurId === body.sortantId);
    if (!sortant) throw new NotFoundException('Ce vendeur n’est pas membre');
    if (membres.some((m) => m.vendeurId === body.remplacanteId)) throw new ConflictException('Elle est déjà membre');
    const nombreTours = (await this.likelembas.tours(id)).nombre;
    const tour = position(likelemba.debut, likelemba.frequence, nombreTours, jourLocal()).tour;
    // ordre = son premier tour : s'il est passé, il a déjà reçu (au moins une fois).
    if (sortant.ordre <= tour) throw new BadRequestException('Ce membre a déjà reçu : on ne peut plus le remplacer');
    const [remplacante] = await this.db
      .select({ id: vendeurs.id })
      .from(vendeurs)
      .where(
        and(
          eq(vendeurs.id, body.remplacanteId),
          eq(vendeurs.marcheId, moi.marcheId ?? ''),
          eq(vendeurs.reseauActif, true),
          eq(vendeurs.suspendu, false),
        ),
      );
    if (!remplacante) throw new NotFoundException('Cette collègue est introuvable dans votre réseau');

    await this.db.transaction(async (tx) => {
      await tx
        .update(membresLikelemba)
        .set({
          vendeurId: body.remplacanteId,
          reglesAccepteesLe: null,
          operateur: null,
          numeroMobile: null,
          objectif: null,
          cleConfirmation: sql`replace(gen_random_uuid()::text, '-', '')`,
        })
        .where(and(eq(membresLikelemba.likelembaId, id), eq(membresLikelemba.vendeurId, body.sortantId)));
      // Elle reprend aussi tous ses tours (deux avec deux parts) et sa part.
      await tx
        .update(toursLikelemba)
        .set({ vendeurId: body.remplacanteId })
        .where(and(eq(toursLikelemba.likelembaId, id), eq(toursLikelemba.vendeurId, body.sortantId)));
      await tx
        .update(cotisations)
        .set({ vendeurId: body.remplacanteId })
        .where(and(eq(cotisations.likelembaId, id), eq(cotisations.vendeurId, body.sortantId)));
      await tx
        .update(echangesTour)
        .set({ statut: 'annule', reponduLe: new Date() })
        .where(
          and(
            eq(echangesTour.likelembaId, id),
            eq(echangesTour.statut, 'en_attente'),
            or(eq(echangesTour.demandeurId, body.sortantId), eq(echangesTour.autreId, body.sortantId)),
          ),
        );
      await tx.insert(remplacementsLikelemba).values({
        likelembaId: id,
        sortantId: body.sortantId,
        remplacanteId: body.remplacanteId,
        ordre: sortant.ordre,
      });
    });
    await this.prevenir(likelemba, [body.remplacanteId], {
      titre: `${moi.nom} vous a mis dans la tontine « ${likelemba.nom} »`,
      corps: `Vous prenez la place d’un membre : vous recevez au tour ${sortant.ordre}. Touchez pour lire les règles.`,
      cle: `remplacement-${id}-${body.remplacanteId}`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  /** L'organisatrice note une aide donnée avec la caisse sociale (deuil, maladie…). */
  @Post(':id/caisse-sociale/sorties')
  async sortieCaisse(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: sortieSchema }) body: z.infer<typeof sortieSchema>,
  ) {
    const likelemba = await this.likelembas.organisee(id, moi);
    if (likelemba.caisseSociale === null) throw new BadRequestException('Cette tontine n’a pas de caisse sociale');
    const membres = await this.likelembas.membres(id, moi);
    if (!membres.some((m) => m.vendeurId === body.beneficiaireId)) throw new NotFoundException('Ce vendeur n’est pas membre');
    // Le solde tel que tout le groupe le voit (chaque cotisation apporte la caisse × la part du membre).
    const solde = (await this.likelembas.details(moi, [id]))[0].caisseSociale?.solde ?? 0;
    if (body.montant > Number(solde)) {
      throw new BadRequestException(`Il reste seulement ${argent(Number(solde), likelemba.devise)} dans la caisse`);
    }
    await this.db.insert(sortiesCaisseSociale).values({ likelembaId: id, ...body });
    await this.prevenir(likelemba, membres.map((m) => m.vendeurId).filter((v) => v !== moi.id), {
      titre: `Caisse sociale : ${argent(body.montant, likelemba.devise)} donnés`,
      corps: `Tontine « ${likelemba.nom} » : ${body.motif}.`,
      cle: `caisse-${id}-${Date.now()}`,
    });
    return (await this.likelembas.details(moi, [id]))[0];
  }

  private async echangeEnAttente(likelembaId: string, eid: string) {
    const [echange] = await this.db
      .select()
      .from(echangesTour)
      .where(and(eq(echangesTour.id, eid), eq(echangesTour.likelembaId, likelembaId)));
    if (!echange) throw new NotFoundException('Échange introuvable');
    if (echange.statut !== 'en_attente') throw new ConflictException('Cet échange a déjà une réponse');
    return echange;
  }

  /** Garde membres_likelemba.ordre = le premier tour de chacun (pour trier les membres). */
  private async premierTour(tx: Pick<Database, 'update'>, likelembaId: string, vendeurIds: string[]) {
    for (const vendeurId of vendeurIds) {
      await tx
        .update(membresLikelemba)
        .set({
          ordre: sql`(select min(${toursLikelemba.tour}) from ${toursLikelemba}
            where ${toursLikelemba.likelembaId} = ${likelembaId} and ${toursLikelemba.vendeurId} = ${vendeurId})`,
        })
        .where(and(eq(membresLikelemba.likelembaId, likelembaId), eq(membresLikelemba.vendeurId, vendeurId)));
    }
  }

  private async prevenir(likelemba: Likelemba, vendeurIds: string[], message: { titre: string; corps: string; cle: string }) {
    const travail: TravailInfoLikelemba = {
      likelembaId: likelemba.id,
      vendeurIds,
      titre: message.titre,
      corps: message.corps,
    };
    await this.file.add(MESSAGE.infoLikelemba, travail, { ...OPTIONS_TRAVAIL, jobId: message.cle });
  }

  /** L'organisatrice arrête la likelemba (erreur, groupe dissous). */
  @Delete(':id')
  @HttpCode(204)
  async supprimer(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    await this.likelembas.organisee(id, moi);
    await this.db.delete(likelembas).where(and(eq(likelembas.id, id), eq(likelembas.createurId, moi.id)));
  }
}
