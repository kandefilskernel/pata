import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { CommandesController } from './commandes.controller.js';

@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION })],
  controllers: [CommandesController],
})
export class CommandesModule {}
