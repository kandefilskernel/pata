import { BadRequestException, Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { z } from 'zod';
import type { Vendeur } from '../db/schema.js';
import { Exige, PermissionGuard, permissionsDe } from './permissions.js';
import { TableauService } from './tableau.service.js';

const tableauSchema = z.object({
  marcheId: z.uuid().optional(),
  jours: z.coerce.number().int().min(1).max(365).default(30),
});

/**
 * Administration (section 9.2, module 10) pour l'équipe Pata, et tableaux de bord (section 5.3)
 * pour le comité de chaque marché, limité à son marché.
 */
@Controller('admin')
@UseGuards(PermissionGuard)
export class AdminController {
  constructor(private readonly tableau: TableauService) {}

  /** Qui est connecté et ce qu'il peut faire : la page web n'affiche que ce qui est permis. */
  @Get('moi')
  @Exige('tableau')
  moi(@CurrentUser() moi: Vendeur) {
    return {
      id: moi.id,
      nom: moi.nom,
      role: moi.role,
      niveauAdmin: moi.role === 'admin' ? (moi.niveauAdmin ?? 'lecture') : null,
      marcheId: moi.marcheId,
      permissions: permissionsDe(moi),
    };
  }

  /** Sans marché : tous les marchés ensemble, pour l'équipe Pata. Chiffres agrégés seulement. */
  @Get('tableau')
  @Exige('tableau')
  tableauDeBord(@CurrentUser() moi: Vendeur, @Query({ schema: tableauSchema }) query: z.infer<typeof tableauSchema>) {
    if (moi.role === 'comite') {
      // Le comité de marché ne voit que son marché.
      if (query.marcheId && query.marcheId !== moi.marcheId) throw new ForbiddenException('Accès limité à votre marché');
      if (!moi.marcheId) throw new BadRequestException('Votre compte n’est rattaché à aucun marché');
      return this.tableau.pour(moi.marcheId, query.jours);
    }
    return this.tableau.pour(query.marcheId ?? null, query.jours);
  }
}
