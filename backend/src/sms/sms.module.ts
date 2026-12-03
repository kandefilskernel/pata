import { Module } from '@nestjs/common';
import { ConsoleSmsProvider, SmsProvider } from './sms.provider.js';

@Module({
  providers: [{ provide: SmsProvider, useClass: ConsoleSmsProvider }],
  exports: [SmsProvider],
})
export class SmsModule {}
