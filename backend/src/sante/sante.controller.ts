import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { InjectQueue } from '@nestjs/bullmq';
import { SkipThrottle } from '@nestjs/throttler';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { FILE_DIFFUSION } from '../notifications/files.js';

/** Vérifications de santé pour l'équilibreur de charge (architecture, section 4). */
@Public()
@SkipThrottle()
@Controller()
export class SanteController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(FILE_DIFFUSION) private readonly file: Queue,
  ) {}

  /** Le processus répond (ne touche à rien d'autre). */
  @Get('health')
  health() {
    return { status: 'ok' };
  }

  /** Le serveur peut travailler : base et Redis joignables. */
  @Get('ready')
  async ready() {
    try {
      await this.db.execute(sql`select 1`);
      await this.file.getJobCounts('waiting'); // un vrai aller-retour vers Redis
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException({ status: 'indisponible' });
    }
  }
}
