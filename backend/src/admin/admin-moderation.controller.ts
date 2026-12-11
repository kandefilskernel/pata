import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { aliasedTable, and, count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  annonces,
  cibleSignalement,
  genreAnnonce,
  marches,
  motifSignalement,
  notesAdmin,
  signalements,
  statutSignalement,
  vendeurs,
  type Vendeur,
} from '../db/schema.js';
import { FILE_DIFFUSION, MESSAGE, OPTIONS_TRAVAIL } from '../notifications/files.js';
import { JournalService } from './journal.service.js';
import { decalage, enPage, pageSchema } from './pagination.js';
import { Exige, PermissionGuard } from './permissions.js';
import { PhotosService } from './photos.service.js';

const message = z.string().trim().min(3).max(500);
const annoncesSchema = pageSchema.extend({ genre: z.enum(genreAnnonce.enumValues).optional() });
const creerAnnonceSchema = z.object({ message, marcheId: z.uuid().nullable().optional() });
const avertissementSchema = z.object({ message });
const noteSchema = z.object({ texte: z.string().trim().min(1).max(1000) });
const signalementsSchema = pageSchema.extend({
  statut: z.enum(statutSignalement.enumValues).default('ouvert'),
  cible: z.enum(cibleSignalement.enumValues).optional(),
  motif: z.enum(motifSignalement.enumValues).optional(),
});
const traiterSchema = z.discriminatedUnion('cible', [
  z.object({
    cible: z.literal('photo'),
    photoUrl: z.string().min(1).max(200),
    decision: z.enum(['rejeter', 'retenir', 'retirer_photo']),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    cible: z.literal('vendeur'),
    vendeurId: z.uuid(),
    decision: z.enum(['rejeter', 'retenir']),
    note: z.string().trim().max(300).optional(),
  }),
]);

const auteurs = aliasedTable(vendeurs, 'auteurs');

/**
 * Parler aux vendeuses et traiter ce qu'elles signalent : annonces (à un marché ou à tous),
 * avertissements, notes internes de l'équipe, signalements envoyés depuis l'application.
 */
@Controller('admin')
@UseGuards(PermissionGuard)
export class AdminModerationController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
    private readonly journal: JournalService,
    private readonly photos: PhotosService,
  ) {}

  @Get('annonces')
  @Exige('voir')
  async annonces(@Query({ schema: annoncesSchema }) query: z.infer<typeof annoncesSchema>) {
    const filtre = query.genre ? eq(annonces.genre, query.genre) : undefined;
    const destinataire = aliasedTable(vendeurs, 'destinataire');
    const [elements, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: annonces.id,
          genre: annonces.genre,
          message: annonces.message,
          marche: marches.nom,
          vendeurId: annonces.vendeurId,
          vendeur: destinataire.nom,
          admin: vendeurs.nom,
          destinataires: annonces.destinataires,
          creeLe: annonces.creeLe,
        })
        .from(annonces)
        .leftJoin(marches, eq(marches.id, annonces.marcheId))
        .leftJoin(vendeurs, eq(vendeurs.id, annonces.adminId))
        .leftJoin(destinataire, eq(destinataire.id, annonces.vendeurId))
        .where(filtre)
        .orderBy(desc(annonces.creeLe), desc(annonces.id))
        .limit(query.taille)
        .offset(decalage(query)),
      this.db.select({ total: count() }).from(annonces).where(filtre),
    ]);
    return enPage(elements, total, query);
  }

  /** Une annonce part à tous les vendeurs inscrits du marché choisi (ou de tous les marchés), en arrière-plan. */
  @Post('annonces')
  @Exige('gerer')
  async creerAnnonce(@CurrentUser() moi: Vendeur, @Body({ schema: creerAnnonceSchema }) body: z.infer<typeof creerAnnonceSchema>) {
    if (body.marcheId) {
      const [marche] = await this.db.select({ id: marches.id }).from(marches).where(eq(marches.id, body.marcheId));
      if (!marche) throw new NotFoundException('Marché introuvable');
    }
    const annonce = await this.db.transaction(async (tx) => {
      const [creee] = await tx
        .insert(annonces)
        .values({ adminId: moi.id, genre: 'annonce', marcheId: body.marcheId ?? null, message: body.message })
        .returning();
      await this.journal.noter(
        moi.id,
        { action: 'annonce.envoyer', cibleType: 'annonce', cibleId: creee.id, details: { marcheId: creee.marcheId, message: body.message } },
        tx,
      );
      return creee;
    });
    await this.envoyer(annonce.id);
    return annonce;
  }

  /** Avertissement à une vendeuse, avant d'en venir à la suspension. Gardé aussi dans ses notes internes. */
  @Post('vendeurs/:id/avertissement')
  @Exige('moderer')
  async avertir(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: avertissementSchema }) body: z.infer<typeof avertissementSchema>,
  ) {
    const annonce = await this.db.transaction(async (tx) => {
      const [cible] = await tx.select({ id: vendeurs.id, nom: vendeurs.nom }).from(vendeurs).where(eq(vendeurs.id, id));
      if (!cible) throw new NotFoundException('Vendeur introuvable');
      const [creee] = await tx
        .insert(annonces)
        .values({ adminId: moi.id, genre: 'avertissement', vendeurId: id, message: body.message })
        .returning();
      await tx.insert(notesAdmin).values({ vendeurId: id, adminId: moi.id, texte: `Avertissement envoyé : ${body.message}` });
      await this.journal.noter(
        moi.id,
        { action: 'vendeur.avertir', cibleType: 'vendeur', cibleId: id, details: { nom: cible.nom, message: body.message } },
        tx,
      );
      return creee;
    });
    await this.envoyer(annonce.id);
    return annonce;
  }

  /** Notes internes de l'équipe sur un vendeur ; il ne les voit jamais. */
  @Get('vendeurs/:id/notes')
  @Exige('voir')
  notes(@Param('id', { schema: z.uuid() }) id: string) {
    return this.db
      .select({ id: notesAdmin.id, texte: notesAdmin.texte, admin: vendeurs.nom, creeLe: notesAdmin.creeLe })
      .from(notesAdmin)
      .leftJoin(vendeurs, eq(vendeurs.id, notesAdmin.adminId))
      .where(eq(notesAdmin.vendeurId, id))
      .orderBy(desc(notesAdmin.creeLe))
      .limit(100);
  }

  @Post('vendeurs/:id/notes')
  @Exige('moderer')
  async ajouterNote(
    @CurrentUser() moi: Vendeur,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: noteSchema }) body: z.infer<typeof noteSchema>,
  ) {
    const [cible] = await this.db.select({ id: vendeurs.id }).from(vendeurs).where(eq(vendeurs.id, id));
    if (!cible) throw new NotFoundException('Vendeur introuvable');
    const [note] = await this.db.insert(notesAdmin).values({ vendeurId: id, adminId: moi.id, texte: body.texte }).returning();
    return note;
  }

  /**
   * Signalements regroupés par ce qui est signalé (une photo, un vendeur) : la même photo signalée
   * par dix collègues n'apparaît qu'une fois, avec « 10 signalements ». Les plus signalés d'abord.
   */
  @Get('signalements')
  @Exige('voir')
  async signalements(@Query({ schema: signalementsSchema }) query: z.infer<typeof signalementsSchema>) {
    const filtre = sql.join(
      [
        sql`s.statut = ${query.statut}`,
        query.cible ? sql`s.cible = ${query.cible}` : sql`true`,
        query.motif ? sql`s.motif = ${query.motif}` : sql`true`,
      ],
      sql` and `,
    );
    const [elements, [compte]] = await Promise.all([
      this.lignes(sql`
        select s.cible, s.photo_url as "photoUrl", s.vendeur_id as "vendeurId", v.nom as vendeur, m.nom as marche,
               v.suspendu, count(*)::int as nombre, array_agg(distinct s.motif::text) as motifs,
               (array_agg(s.commentaire order by s.cree_le desc) filter (where s.commentaire is not null))[1:3] as commentaires,
               min(s.cree_le) as "premierLe", max(s.cree_le) as "dernierLe",
               max(s.decision) as decision, max(s.traite_le) as "traiteLe"
        from signalements s
        left join vendeurs v on v.id = s.vendeur_id
        left join marches m on m.id = v.marche_id
        where ${filtre}
        group by s.cible, s.photo_url, s.vendeur_id, v.nom, m.nom, v.suspendu
        order by count(*) desc, max(s.cree_le) desc
        limit ${query.taille} offset ${decalage(query)}`),
      this.lignes(sql`
        select count(distinct (s.cible, coalesce(s.photo_url, s.vendeur_id::text)))::int as total
        from signalements s where ${filtre}`),
    ]);
    return enPage(elements, Number(compte?.total ?? 0), query);
  }

  /**
   * Traiter tous les signalements ouverts d'une même photo ou d'un même vendeur : rejeter (rien à reprocher),
   * retenir (l'équipe a agi, par exemple suspendu depuis la fiche), ou retirer la photo partout où elle sert.
   */
  @Post('signalements/traiter')
  @Exige('moderer')
  @HttpCode(200)
  async traiter(@CurrentUser() moi: Vendeur, @Body({ schema: traiterSchema }) body: z.infer<typeof traiterSchema>) {
    const cible =
      body.cible === 'photo'
        ? and(eq(signalements.cible, 'photo'), eq(signalements.photoUrl, body.photoUrl))
        : and(eq(signalements.cible, 'vendeur'), eq(signalements.vendeurId, body.vendeurId));
    const resultat = await this.db.transaction(async (tx) => {
      const traites = await tx
        .update(signalements)
        .set({
          statut: body.decision === 'rejeter' ? 'rejete' : 'retenu',
          traitePar: moi.id,
          traiteLe: new Date(),
          decision: [body.decision, body.note].filter(Boolean).join(' : '),
        })
        .where(and(cible, eq(signalements.statut, 'ouvert')))
        .returning({ id: signalements.id });
      if (traites.length === 0) throw new NotFoundException('Aucun signalement à traiter');
      const photosRetirees = body.cible === 'photo' && body.decision === 'retirer_photo' ? await this.photos.retirerPartout(body.photoUrl, tx) : 0;
      await this.journal.noter(
        moi.id,
        {
          action: 'signalement.traiter',
          cibleType: body.cible,
          cibleId: body.cible === 'photo' ? body.photoUrl : body.vendeurId,
          details: { decision: body.decision, note: body.note, signalements: traites.length, photosRetirees },
        },
        tx,
      );
      return { signalements: traites.length, photosRetirees };
    });
    if (body.cible === 'photo' && resultat.photosRetirees > 0) await this.photos.effacerSiOrpheline(body.photoUrl);
    return resultat;
  }

  /** Qui a signalé un vendeur ou une photo : pour l'équipe seulement, jamais montré au vendeur signalé. */
  @Get('signalements/detail')
  @Exige('voir')
  detail(@Query({ schema: z.object({ photoUrl: z.string().max(200).optional(), vendeurId: z.uuid().optional() }) }) query: {
    photoUrl?: string;
    vendeurId?: string;
  }) {
    return this.db
      .select({
        id: signalements.id,
        auteur: auteurs.nom,
        auteurId: signalements.auteurId,
        motif: signalements.motif,
        commentaire: signalements.commentaire,
        statut: signalements.statut,
        creeLe: signalements.creeLe,
      })
      .from(signalements)
      .innerJoin(auteurs, eq(auteurs.id, signalements.auteurId))
      .where(
        query.photoUrl
          ? and(eq(signalements.cible, 'photo'), eq(signalements.photoUrl, query.photoUrl))
          : and(eq(signalements.cible, 'vendeur'), eq(signalements.vendeurId, query.vendeurId ?? '00000000-0000-0000-0000-000000000000')),
      )
      .orderBy(desc(signalements.creeLe))
      .limit(100);
  }

  private envoyer(annonceId: string) {
    return this.file.add(MESSAGE.annonce, { annonceId }, { ...OPTIONS_TRAVAIL, jobId: `${MESSAGE.annonce}-${annonceId}` });
  }

  private async lignes(requete: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
    const resultat = (await this.db.execute(requete)) as unknown as { rows?: Record<string, unknown>[] };
    return resultat.rows ?? (resultat as unknown as Record<string, unknown>[]);
  }
}
