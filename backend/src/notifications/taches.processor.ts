import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { and, asc, eq, gt, isNotNull, lt, sql } from 'drizzle-orm';
import type { Env } from '../config/env.js';
import type { Database } from '../db/database.js';
import { commandesGroupees, demandes, notifications, vendeurs } from '../db/schema.js';
import { AlerteService } from './alerte.service.js';
import { FILE_DIFFUSION, FILE_TACHES, MESSAGE, OPTIONS_TRAVAIL } from './files.js';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';

export const TACHE_RAPPEL_STOCK = 'rappel-stock';
export const TACHE_EXPIRATION = 'expiration-demandes';
export const TACHE_CLOTURE_COMMANDES = 'cloture-commandes';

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
