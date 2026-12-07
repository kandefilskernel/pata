import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { and, asc, eq, gt, isNotNull, lt, lte, sql } from 'drizzle-orm';
import type { Env } from '../config/env.js';
import type { Database } from '../db/database.js';
import { alias } from 'drizzle-orm/pg-core';
import { jourDuTour, position } from '../carnet/calendrier-likelemba.js';
import { argent } from '../carnet/devise.js';
import { jourLocal } from '../carnet/etat-credit.js';
import {
  commandesGroupees,
  cotisations,
  credits,
  demandes,
  likelembas,
  membresLikelemba,
  notifications,
  paiementsCredit,
  prets,
  vendeurs,
} from '../db/schema.js';
import { AlerteService } from './alerte.service.js';
import { FILE_DIFFUSION, FILE_TACHES, MESSAGE, OPTIONS_TRAVAIL } from './files.js';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';

export const TACHE_RAPPEL_STOCK = 'rappel-stock';
export const TACHE_EXPIRATION = 'expiration-demandes';
export const TACHE_CLOTURE_COMMANDES = 'cloture-commandes';
export const TACHE_ECHEANCES = 'echeances';
export const TACHE_FIN_SUSPENSIONS = 'fin-suspensions';

const preteurs = alias(vendeurs, 'preteurs');
const emprunteurs = alias(vendeurs, 'emprunteurs');

const TAILLE_LOT = 500;

/** Tâches planifiées : rappel quotidien du stock (5.1) et expiration des demandes (9.4). */
@Processor(FILE_TACHES)
export class TachesProcessor extends WorkerHost {
  private readonly logger = new Logger(TachesProcessor.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly alertes: AlerteService,
    private readonly config: ConfigService<Env, true>,
    @InjectQueue(FILE_DIFFUSION) private readonly diffusion: Queue,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name === TACHE_RAPPEL_STOCK) return this.rappelStock();
    if (job.name === TACHE_EXPIRATION) return this.expirerDemandes();
    if (job.name === TACHE_CLOTURE_COMMANDES) return this.cloturerCommandes();
    if (job.name === TACHE_ECHEANCES) return this.echeances();
    if (job.name === TACHE_FIN_SUSPENSIONS) return this.leverSuspensions();
  }

  /** Suspensions temporaires arrivées à leur terme : les comptes reviennent dans le réseau. */
  private async leverSuspensions(): Promise<void> {
    const levees = await this.db
      .update(vendeurs)
      .set({ suspendu: false, suspenduJusquA: null, motifSuspension: null })
      .where(and(eq(vendeurs.suspendu, true), lte(vendeurs.suspenduJusquA, new Date())))
      .returning({ id: vendeurs.id });
    if (levees.length > 0) this.logger.log(`${levees.length} suspension(s) temporaire(s) levée(s)`);
  }

  /** À la date limite, la commande groupée part toute seule chez le grossiste. */
  private async cloturerCommandes(): Promise<void> {
    const parties = await this.db
      .update(commandesGroupees)
      .set({ statut: 'envoyee' })
      .where(and(eq(commandesGroupees.statut, 'ouverte'), lt(commandesGroupees.dateLimite, new Date())))
      .returning({ id: commandesGroupees.id });
    for (const { id } of parties) {
      await this.diffusion.add(
        MESSAGE.commandeEnvoyee,
        { commandeId: id },
        { ...OPTIONS_TRAVAIL, jobId: `${MESSAGE.commandeEnvoyee}-${id}-envoyee` },
      );
    }
    if (parties.length > 0) this.logger.log(`${parties.length} commande(s) groupée(s) envoyée(s) à la date limite`);
  }

  /** Push seulement : un SMS par vendeur et par jour coûterait trop cher. */
  private async rappelStock(): Promise<void> {
    let apres = '00000000-0000-0000-0000-000000000000';
    let total = 0;
    for (;;) {
      const lot = await this.db
        .select()
        .from(vendeurs)
        .where(and(isNotNull(vendeurs.marcheId), isNotNull(vendeurs.nom), gt(vendeurs.id, apres)))
        .orderBy(asc(vendeurs.id))
        .limit(TAILLE_LOT);
      if (lot.length === 0) break;
      apres = lot[lot.length - 1].id;

      await this.db
        .insert(notifications)
        .values(lot.map((v) => ({ vendeurId: v.id, type: 'rappel_stock' as const })));
      await this.alertes.prevenir(lot, {
        titre: 'Votre stock est-il à jour ?',
        corps: 'Confirmez avant d’ouvrir.',
        donnees: { type: 'rappel_stock' },
      });
      total += lot.length;
    }
    this.logger.log(`Rappel de stock envoyé à ${total} vendeur(s)`);
  }

  /**
   * Chaque matin : « 3 clients doivent vous payer aujourd'hui » (push au vendeur ; Pata n'écrit
   * jamais au client), et les prêts à rendre aujourd'hui (push, SMS de secours pour l'emprunteur).
   */
  private async echeances(): Promise<void> {
    const aujourdhui = jourLocal();
    const paye = this.db
      .select({ creditId: paiementsCredit.creditId, total: sql<number>`sum(${paiementsCredit.montant})`.as('total') })
      .from(paiementsCredit)
      .groupBy(paiementsCredit.creditId)
      .as('paye');
    const dus = await this.db
      .select({
        vendeur: vendeurs,
        nombre: sql<number>`count(*)::int`,
        reste: sql<number>`sum(${credits.montant} - coalesce(${paye.total}, 0))::int`,
      })
      .from(credits)
      .innerJoin(vendeurs, eq(vendeurs.id, credits.vendeurId))
      .leftJoin(paye, eq(paye.creditId, credits.id))
      .where(and(eq(credits.echeance, aujourdhui), sql`${credits.montant} > coalesce(${paye.total}, 0)`))
      .groupBy(vendeurs.id);
    for (const { vendeur, nombre, reste } of dus) {
      await this.db.insert(notifications).values({ vendeurId: vendeur.id, type: 'credit' });
      await this.alertes.prevenir([vendeur], {
        titre: nombre > 1 ? `${nombre} clients doivent vous payer aujourd’hui` : 'Un client doit vous payer aujourd’hui',
        corps: `${reste.toLocaleString('fr-FR')} FC en tout. Touchez pour les relancer.`,
        donnees: { type: 'credit' },
      });
    }

    const aRendre = await this.db
      .select({ pret: prets, preteur: preteurs, emprunteur: emprunteurs })
      .from(prets)
      .innerJoin(preteurs, eq(preteurs.id, prets.preteurId))
      .innerJoin(emprunteurs, eq(emprunteurs.id, prets.emprunteurId))
      .where(and(eq(prets.statut, 'en_cours'), eq(prets.echeance, aujourdhui)));
    for (const { pret, preteur, emprunteur } of aRendre) {
      const donnees = { type: 'pret', pretId: pret.id };
      await this.db.insert(notifications).values([
        { vendeurId: emprunteur.id, type: 'pret', pretId: pret.id },
        { vendeurId: preteur.id, type: 'pret', pretId: pret.id },
      ]);
      await this.alertes.prevenir(
        [emprunteur],
        { titre: `À rendre aujourd’hui à ${preteur.nom} : ${pret.objet}`, corps: 'Prêt de marchandise', donnees },
        `Pata Leo : vous avez promis de rendre aujourd’hui ${pret.objet} à ${preteur.nom}.`,
      );
      await this.alertes.prevenir([preteur], {
        titre: `${emprunteur.nom} doit vous rendre aujourd’hui : ${pret.objet}`,
        corps: 'Quand c’est rendu, notez-le dans Pata Leo',
        donnees,
      });
    }
    const likelembasDuJour = await this.likelembasDuJour(aujourdhui);
    const likelembasDemain = await this.likelembasDeDemain(aujourdhui);
    if (dus.length + aRendre.length + likelembasDuJour + likelembasDemain > 0) {
      this.logger.log(
        `Échéances du ${aujourdhui} : ${dus.length} vendeur(s) à payer, ${aRendre.length} prêt(s) à rendre, ${likelembasDuJour} likelemba(s), ${likelembasDemain} rappel(s) pour demain`,
      );
    }
  }

  /**
   * Jour de cotisation : les membres qui n'ont pas encore cotisé sont rappelés,
   * et celui dont c'est le tour est prévenu (push seulement). Renvoie le nombre de likelembas concernées.
   */
  private async likelembasDuJour(aujourdhui: string): Promise<number> {
    const liste = await this.db.select().from(likelembas).where(lte(likelembas.debut, aujourdhui));
    let total = 0;
    for (const l of liste) {
      const membres = await this.db
        .select({ ordre: membresLikelemba.ordre, vendeur: vendeurs })
        .from(membresLikelemba)
        .innerJoin(vendeurs, eq(vendeurs.id, membresLikelemba.vendeurId))
        .where(eq(membresLikelemba.likelembaId, l.id));
      const pos = position(l.debut, l.frequence, membres.length, aujourdhui);
      if (pos.terminee || pos.jourTour !== aujourdhui) continue;
      const payes = await this.db
        .select({ vendeurId: cotisations.vendeurId })
        .from(cotisations)
        .where(and(eq(cotisations.likelembaId, l.id), eq(cotisations.tour, pos.tour)));
      const beneficiaire = membres.find((m) => m.ordre === pos.tour)?.vendeur;
      if (!beneficiaire) continue;
      const aCotiser = membres
        .map((m) => m.vendeur)
        .filter((v) => v.id !== beneficiaire.id && !payes.some((p) => p.vendeurId === v.id));

      await this.db.insert(notifications).values(
        [beneficiaire, ...aCotiser].map((v) => ({ vendeurId: v.id, type: 'likelemba' as const, likelembaId: l.id })),
      );
      const donnees = { type: 'likelemba', likelembaId: l.id };
      await this.alertes.prevenir([beneficiaire], {
        titre: `Likelemba « ${l.nom} » : c’est votre tour aujourd’hui`,
        corps: `Vous recevez ${argent(l.montant * membres.length, l.devise)}`,
        donnees,
      });
      await this.alertes.prevenir(aCotiser, {
        titre: `Likelemba « ${l.nom} » : cotisez aujourd’hui`,
        corps: `${argent(l.montant, l.devise)} pour ${beneficiaire.nom}${l.caisseSociale ? ` (+ ${argent(l.caisseSociale, l.devise)} caisse sociale)` : ''}`,
        donnees,
      });
      total++;
    }
    return total;
  }

  /**
   * La veille du jour de cotisation : « Demain : 5 000 FC pour Mama Rose », pour que chacun prépare
   * l'argent, et « Demain c'est votre tour » à celle qui reçoit. Renvoie le nombre de likelembas concernées.
   */
  private async likelembasDeDemain(aujourdhui: string): Promise<number> {
    const demain = jourDuTour(aujourdhui, 'jour', 2);
    const liste = await this.db.select().from(likelembas).where(lte(likelembas.debut, demain));
    let total = 0;
    for (const l of liste) {
      const membres = await this.db
        .select({ ordre: membresLikelemba.ordre, vendeur: vendeurs })
        .from(membresLikelemba)
        .innerJoin(vendeurs, eq(vendeurs.id, membresLikelemba.vendeurId))
        .where(eq(membresLikelemba.likelembaId, l.id));
      const pos = position(l.debut, l.frequence, membres.length, demain);
      if (pos.terminee || pos.tour === 0 || pos.jourTour !== demain) continue;
      const beneficiaire = membres.find((m) => m.ordre === pos.tour)?.vendeur;
      if (!beneficiaire) continue;
      const payes = await this.db
        .select({ vendeurId: cotisations.vendeurId })
        .from(cotisations)
        .where(and(eq(cotisations.likelembaId, l.id), eq(cotisations.tour, pos.tour)));
      const aCotiser = membres
        .map((m) => m.vendeur)
        .filter((v) => v.id !== beneficiaire.id && !payes.some((p) => p.vendeurId === v.id));
      // Avec la caisse sociale, chacun donne un peu plus à chaque tour (à l'organisatrice).
      const caisse = l.caisseSociale ? ` (+ ${argent(l.caisseSociale, l.devise)} caisse sociale)` : '';
      const pourCotiser = `Demain : ${argent(l.montant, l.devise)} pour ${beneficiaire.nom}${caisse}`;
      const pourRecevoir = 'Demain c’est votre tour de recevoir';

      await this.db.insert(notifications).values([
        { vendeurId: beneficiaire.id, type: 'likelemba' as const, likelembaId: l.id, detail: pourRecevoir },
        ...aCotiser.map((v) => ({ vendeurId: v.id, type: 'likelemba' as const, likelembaId: l.id, detail: pourCotiser })),
      ]);
      const donnees = { type: 'likelemba', likelembaId: l.id };
      await this.alertes.prevenir([beneficiaire], {
        titre: `Likelemba « ${l.nom} » : ${pourRecevoir.toLowerCase()}`,
        corps: `Vous recevrez ${argent(l.montant * membres.length, l.devise)}`,
        donnees,
      });
      await this.alertes.prevenir(aCotiser, {
        titre: `Likelemba « ${l.nom} » : préparez votre cotisation`,
        corps: pourCotiser,
        donnees,
      });
      total++;
    }
    return total;
  }

  private async expirerDemandes(): Promise<void> {
    const minutes = this.config.get('DEMANDE_EXPIRATION_MINUTES', { infer: true });
    if (!minutes) return;
    const expirees = await this.db
      .update(demandes)
      .set({ statut: 'expiree' })
      .where(
        and(
          eq(demandes.statut, 'ouverte'),
          lt(demandes.creeLe, sql`now() - make_interval(mins => ${minutes})`),
        ),
      )
      .returning({ id: demandes.id });
    if (expirees.length > 0) this.logger.log(`${expirees.length} demande(s) expirée(s)`);
  }
}
