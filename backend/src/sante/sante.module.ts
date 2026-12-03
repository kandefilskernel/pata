import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { SanteController } from './sante.controller.js';

@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION })],
  controllers: [SanteController],
})
export class SanteModule {}
