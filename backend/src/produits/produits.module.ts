import { Module } from '@nestjs/common';
import { ProduitsController } from './produits.controller.js';

@Module({ controllers: [ProduitsController] })
export class ProduitsModule {}
