import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { CaisseController } from './caisse.controller.js';
import { CreditsController } from './credits.controller.js';
import { LikelembasController } from './likelembas.controller.js';
import { LikelembasService } from './likelembas.service.js';
import { PaiementsLikelembaController } from './paiements-likelemba.controller.js';
import { PretsController } from './prets.controller.js';
import { RemisesLikelembaController } from './remises-likelemba.controller.js';

/** Carnet (ajouts du 4 décembre 2026) : crédits des clients, prêts entre vendeurs, likelemba, cahier de caisse. */
@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION }), ReputationModule],
  controllers: [CreditsController, PretsController, LikelembasController, PaiementsLikelembaController, RemisesLikelembaController, CaisseController],
  providers: [LikelembasService],
  exports: [LikelembasService], // l'administration lit le score de tontine des vendeurs
})
export class CarnetModule {}
