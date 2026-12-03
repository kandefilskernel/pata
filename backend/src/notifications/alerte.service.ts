import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { inArray } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { vendeurs, type Vendeur } from '../db/schema.js';
import { PushService, type MessagePush } from '../push/push.service.js';
import { SmsProvider } from '../sms/sms.provider.js';

/** Prévient des vendeurs : push s'ils ont un jeton, SMS sinon (si un texte SMS est fourni). */
@Injectable()
export class AlerteService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly push: PushService,
    private readonly sms: SmsProvider,
  ) {}

  async prevenir(destinataires: Vendeur[], message: MessagePush, texteSms?: string): Promise<void> {
    const avecPush = destinataires.filter((v) => v.jetonPush);
    const refuses = await this.push.envoyer(
      avecPush.map((v) => v.jetonPush!),
      message,
    );
    if (refuses.length > 0) {
      await this.db.update(vendeurs).set({ jetonPush: null }).where(inArray(vendeurs.jetonPush, refuses));
    }

    if (!texteSms) return;
    const sansPush = destinataires.filter((v) => !v.jetonPush || refuses.includes(v.jetonPush));
    for (const vendeur of sansPush) {
      await this.sms.envoyer(vendeur.telephone, texteSms);
    }
  }
}
