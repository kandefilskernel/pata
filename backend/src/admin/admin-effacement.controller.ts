import { Body, Controller, ForbiddenException, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CodesService } from '../auth/codes.service.js';
import type { Database } from '../db/database.js';
import { journalAdmin, vendeurs, type Vendeur } from '../db/schema.js';
import { Exige, PermissionGuard } from './permissions.js';

export const PHRASE_EFFACEMENT = 'SUPPRIMER TOUT PATA LEO';

const effacerSchema = z.object({
  phrase: z.string().trim(),
  code: z.string().regex(/^\d{6}$/),
});

/**
 * Remise à zéro de Pata Leo : efface toutes les données (marchés, vendeuses, stocks, carnets, tontines…)
 * et ne garde que les comptes de l'équipe, pour pouvoir se reconnecter. Réservé au niveau « super »,
 * derrière une phrase à recopier et un code SMS envoyé au numéro de la personne connectée.
 */
@Controller('admin/effacement')
@UseGuards(PermissionGuard)
export class AdminEffacementController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly codes: CodesService,
  ) {}

  /** Étape 1 : envoie un code SMS à la personne connectée. */
  @Post('code')
  @HttpCode(204)
  @Exige('effacer')
  async envoyerCode(@CurrentUser() moi: Vendeur): Promise<void> {
    await this.codes.envoyer(moi.telephone);
  }

  /** Étape 2 : la phrase et le code sont bons, tout est effacé (sauf les admins). */
  @Post()
  @HttpCode(200)
  @Exige('effacer')
  async effacer(@CurrentUser() moi: Vendeur, @Body({ schema: effacerSchema }) body: z.infer<typeof effacerSchema>) {
    if (moi.role !== 'admin') throw new ForbiddenException('Accès réservé');
    if (body.phrase !== PHRASE_EFFACEMENT) throw new ForbiddenException('La phrase de confirmation est incorrecte');
    if (!(await this.codes.verifier(moi.telephone, body.code))) throw new ForbiddenException('Code incorrect ou expiré');

    const garde = await this.db.transaction(async (tx) => {
      const admins = await tx.select().from(vendeurs).where(eq(vendeurs.role, 'admin'));
      const { rows } = await tx.execute<{ tablename: string }>(
        sql`select tablename from pg_tables where schemaname = 'public'`,
      );
      // Une seule instruction pour toutes les tables : pas besoin de CASCADE ni d'ordre entre elles.
      const tables = sql.join(
        rows.map((r) => sql.identifier(r.tablename)),
        sql`, `,
      );
      await tx.execute(sql`truncate table ${tables} restart identity`);
      // Les marchés ont disparu : les admins sont remis sans marché.
      if (admins.length) await tx.insert(vendeurs).values(admins.map((a) => ({ ...a, marcheId: null })));
      await tx.insert(journalAdmin).values({
        adminId: moi.id,
        action: 'pata.effacer_tout',
        cibleType: 'pata',
        details: { adminsGardes: admins.length },
      });
      return admins.length;
    });
    return { efface: true, adminsGardes: garde };
  }
}
