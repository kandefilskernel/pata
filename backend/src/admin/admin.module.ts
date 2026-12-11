import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module.js';
import { CarnetModule } from '../carnet/carnet.module.js';
import { FichiersModule } from '../fichiers/fichiers.module.js';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { AdminActiviteController } from './admin-activite.controller.js';
import { AdminEffacementController } from './admin-effacement.controller.js';
import { AdminCatalogueController } from './admin-catalogue.controller.js';
import { AdminMarchesController } from './admin-marches.controller.js';
import { AdminModerationController } from './admin-moderation.controller.js';
import { AdminRemisesController } from './admin-remises.controller.js';
import { AdminSuiviController } from './admin-suivi.controller.js';
import { AdminVendeursController } from './admin-vendeurs.controller.js';
import { AdminController } from './admin.controller.js';
import { CategoriesController } from './categories.controller.js';
import { JournalService } from './journal.service.js';
import { PermissionGuard } from './permissions.js';
import { PhotosService } from './photos.service.js';
import { TableauService } from './tableau.service.js';

@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION }), ReputationModule, FichiersModule, CarnetModule, AuthModule],
  controllers: [
    AdminController,
    AdminVendeursController,
    AdminMarchesController,
    AdminCatalogueController,
    AdminEffacementController,
    AdminActiviteController,
    AdminModerationController,
    AdminRemisesController,
    AdminSuiviController,
    CategoriesController,
  ],
  providers: [TableauService, JournalService, PhotosService, PermissionGuard],
})
export class AdminModule {}
