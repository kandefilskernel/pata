import { Module } from '@nestjs/common';
import { FichiersModule } from '../fichiers/fichiers.module.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { VendeursController } from './vendeurs.controller.js';
import { VendeursRepository } from './vendeurs.repository.js';

@Module({
  imports: [FichiersModule, ReputationModule],
  controllers: [VendeursController],
  providers: [VendeursRepository],
  exports: [VendeursRepository],
})
export class VendeursModule {}
