import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { FILE_DIFFUSION } from '../notifications/files.js';
import { StocksController } from './stocks.controller.js';

@Module({
  imports: [BullModule.registerQueue({ name: FILE_DIFFUSION })],
  controllers: [StocksController],
})
export class StocksModule {}
