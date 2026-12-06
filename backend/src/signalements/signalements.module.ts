import { Module } from '@nestjs/common';
import { SignalementsController } from './signalements.controller.js';

@Module({ controllers: [SignalementsController] })
export class SignalementsModule {}
