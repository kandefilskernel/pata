import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '../db/database.js';
import { journalAdmin } from '../db/schema.js';

/** Une transaction Drizzle ou la base elle-même : le journal s'écrit dans la même transaction que le changement. */
type Executeur = Pick<Database, 'insert'>;

export interface Entree {
  action: string;
  cibleType: string;
  cibleId?: string | null;
  details?: Record<string, unknown>;
}

/** Journal de l'administration : qui a fait quoi, sur quoi, et quand. */
@Injectable()
export class JournalService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async noter(adminId: string, entree: Entree, executeur: Executeur = this.db): Promise<void> {
    await executeur.insert(journalAdmin).values({
      adminId,
      action: entree.action,
      cibleType: entree.cibleType,
      cibleId: entree.cibleId ?? null,
      details: entree.details ?? null,
    });
  }
}
