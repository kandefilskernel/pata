import { Module } from '@nestjs/common';
import { SmsModule } from '../sms/sms.module.js';
import { VendeursModule } from '../vendeurs/vendeurs.module.js';
import { AuthController } from './auth.controller.js';
import { CodesService } from './codes.service.js';
import { PinService } from './pin.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import './auth.types.js';

@Module({
  imports: [VendeursModule, SmsModule],
  controllers: [AuthController],
  providers: [CodesService, JwtAuth, PinService],
  exports: [CodesService],
})
export class AuthModule {}
