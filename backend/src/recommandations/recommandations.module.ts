import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { RecommandationsController } from './recommandations.controller.js';

@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION }), ReputationModule],
  controllers: [RecommandationsController],
})
export class RecommandationsModule {}
