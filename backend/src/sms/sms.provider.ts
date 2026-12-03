import { Injectable, Logger } from '@nestjs/common';

/** Envoi de SMS. Le fournisseur réel (présent en RDC) est encore [À CHOISIR]. */
export abstract class SmsProvider {
  abstract envoyer(telephone: string, message: string): Promise<void>;
}

/** Développement uniquement : affiche le SMS dans les logs. Refusé en production (voir config/env.ts). */
@Injectable()
export class ConsoleSmsProvider extends SmsProvider {
  private readonly logger = new Logger('SMS');

  async envoyer(telephone: string, message: string): Promise<void> {
    this.logger.log(`→ ${telephone} : ${message}`);
  }
}
