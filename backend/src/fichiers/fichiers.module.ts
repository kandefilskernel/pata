import { Module } from '@nestjs/common';
import { FichiersService } from './fichiers.service.js';

@Module({ providers: [FichiersService], exports: [FichiersService] })
export class FichiersModule {}
