import { Module } from '@nestjs/common';
import { FichiersModule } from '../fichiers/fichiers.module.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { AdminActiviteController } from './admin-activite.controller.js';
import { AdminCatalogueController } from './admin-catalogue.controller.js';
import { AdminMarchesController } from './admin-marches.controller.js';
import { AdminVendeursController } from './admin-vendeurs.controller.js';
import { AdminController } from './admin.controller.js';
import { CategoriesController } from './categories.controller.js';
import { JournalService } from './journal.service.js';
import { PermissionGuard } from './permissions.js';
import { TableauService } from './tableau.service.js';

@Module({
  imports: [ReputationModule, FichiersModule],
  controllers: [
    AdminController,
    AdminVendeursController,
    AdminMarchesController,
    AdminCatalogueController,
    AdminActiviteController,
    CategoriesController,
  ],
  providers: [TableauService, JournalService, PermissionGuard],
})
export class AdminModule {}
