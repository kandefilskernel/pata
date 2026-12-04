import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { CreditsController } from './credits.controller.js';
import { PretsController } from './prets.controller.js';

/** Carnet : crédits des clients et prêts de marchandise entre vendeurs (ajout du 4 décembre 2026). */
@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION }), ReputationModule],
  controllers: [CreditsController, PretsController],
})
export class CarnetModule {}
