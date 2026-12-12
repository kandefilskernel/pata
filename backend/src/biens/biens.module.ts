import { Module } from '@nestjs/common';
import { FichiersModule } from '../fichiers/fichiers.module.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { VendeursModule } from '../vendeurs/vendeurs.module.js';
import { BiensController } from './biens.controller.js';

/** Maisons et terrains publiés dans le réseau (étape 2 des métiers). */
@Module({
  imports: [FichiersModule, ReputationModule, VendeursModule],
  controllers: [BiensController],
})
export class BiensModule {}
