import { Module } from '@nestjs/common';
import { ReputationModule } from '../reputation/reputation.module.js';
import { AdminController } from './admin.controller.js';
import { CategoriesController } from './categories.controller.js';
import { RolesGuard } from './roles.js';
import { TableauService } from './tableau.service.js';

@Module({
  imports: [ReputationModule],
  controllers: [AdminController, CategoriesController],
  providers: [TableauService, RolesGuard],
  exports: [RolesGuard],
})
export class AdminModule {}
