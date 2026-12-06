import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { Env } from '../config/env.js';
import { FILE_TACHES, OPTIONS_TRAVAIL } from './files.js';
import {
  TACHE_CLOTURE_COMMANDES,
  TACHE_ECHEANCES,
  TACHE_EXPIRATION,
  TACHE_FIN_SUSPENSIONS,
  TACHE_RAPPEL_STOCK,
} from './taches.processor.js';

/**
 * Enregistre les tâches récurrentes dans Redis. Avec plusieurs serveurs, BullMQ
 * garantit qu'une seule copie de chaque tâche tourne à chaque échéance.
 */
@Injectable()
export class TachesPlanificateur implements OnApplicationBootstrap {
  private readonly logger = new Logger(TachesPlanificateur.name);

  constructor(
    @InjectQueue(FILE_TACHES) private readonly file: Queue,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;

    await this.file.upsertJobScheduler(
      TACHE_RAPPEL_STOCK,
      { pattern: this.config.get('RAPPEL_STOCK_CRON', { infer: true }), tz: 'Africa/Lubumbashi' },
      { name: TACHE_RAPPEL_STOCK, opts: OPTIONS_TRAVAIL },
    );

    await this.file.upsertJobScheduler(
      TACHE_ECHEANCES,
      { pattern: this.config.get('ECHEANCES_CRON', { infer: true }), tz: 'Africa/Lubumbashi' },
      { name: TACHE_ECHEANCES, opts: OPTIONS_TRAVAIL },
    );

    await this.file.upsertJobScheduler(
      TACHE_CLOTURE_COMMANDES,
      { every: 5 * 60_000 },
      { name: TACHE_CLOTURE_COMMANDES, opts: OPTIONS_TRAVAIL },
    );

    await this.file.upsertJobScheduler(
      TACHE_FIN_SUSPENSIONS,
      { every: 15 * 60_000 },
      { name: TACHE_FIN_SUSPENSIONS, opts: OPTIONS_TRAVAIL },
    );

    if (this.config.get('DEMANDE_EXPIRATION_MINUTES', { infer: true })) {
      await this.file.upsertJobScheduler(TACHE_EXPIRATION, { every: 5 * 60_000 }, { name: TACHE_EXPIRATION, opts: OPTIONS_TRAVAIL });
    } else {
      await this.file.removeJobScheduler(TACHE_EXPIRATION);
      this.logger.warn('DEMANDE_EXPIRATION_MINUTES non défini : les demandes n’expirent pas (délai [À DÉFINIR])');
    }
  }
}
