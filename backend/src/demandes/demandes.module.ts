import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FichiersModule } from '../fichiers/fichiers.module.js';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { DemandesController } from './demandes.controller.js';
import { ReponsesController } from './reponses.controller.js';

@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION }), FichiersModule, ReputationModule],
  // ReponsesController d'abord : sa route « /demandes/recues » ne doit pas être prise pour un identifiant.
  controllers: [ReponsesController, DemandesController],
})
export class DemandesModule {}
