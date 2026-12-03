import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PushModule } from '../push/push.module.js';
import { ReputationModule } from '../reputation/reputation.module.js';
import { SmsModule } from '../sms/sms.module.js';
import { AlerteService } from './alerte.service.js';
import { DiffusionProcessor } from './diffusion.processor.js';
import { FILE_DIFFUSION, FILE_TACHES } from './files.js';
import { NotificationsController } from './notifications.controller.js';
import { TachesPlanificateur } from './taches.planificateur.js';
import { TachesProcessor } from './taches.processor.js';

@Module({
  imports: [
    BullModule.registerQueue({ name: FILE_DIFFUSION }, { name: FILE_TACHES }),
    PushModule,
    SmsModule,
    ReputationModule,
  ],
  controllers: [NotificationsController],
  providers: [AlerteService, DiffusionProcessor, TachesProcessor, TachesPlanificateur],
})
export class NotificationsModule {}
