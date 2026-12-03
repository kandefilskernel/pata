import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { categories } from '../db/schema.js';

@Controller('categories')
export class CategoriesController {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Suggestions pour « Ce que je vends » (inscription et profil). */
  @Public()
  @Get()
  lister() {
    return this.db.select().from(categories).orderBy(asc(categories.nom));
  }
}
