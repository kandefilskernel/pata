import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { marches } from '../db/schema.js';

@Controller('marches')
export class MarchesController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Liste pour l'inscription (« Choisir mon marché »). Les marchés sont créés par l'équipe Pata. */
  @Public()
  @Get()
  lister() {
    return this.db.select().from(marches).orderBy(asc(marches.ville), asc(marches.nom));
  }
}
