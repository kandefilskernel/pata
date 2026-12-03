import { Module } from '@nestjs/common';
import { ReputationModule } from '../reputation/reputation.module.js';
import { RechercheController } from './recherche.controller.js';

@Module({ imports: [ReputationModule], controllers: [RechercheController] })
export class RechercheModule {}
