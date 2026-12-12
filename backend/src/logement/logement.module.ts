import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { VendeursModule } from '../vendeurs/vendeurs.module.js';
import { LogementController } from './logement.controller.js';

/** Demandes de logement (étape 3 des métiers) : « je cherche une maison à Matete ». */
@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION }), ReputationModule, VendeursModule],
  controllers: [LogementController],
})
export class LogementModule {}
