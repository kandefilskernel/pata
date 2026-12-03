import { Module } from '@nestjs/common';
import { MarchesController } from './marches.controller.js';

@Module({ controllers: [MarchesController] })
export class MarchesModule {}
