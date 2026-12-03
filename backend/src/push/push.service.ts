import { readFile } from 'node:fs/promises';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Messaging } from 'firebase-admin/messaging';
import type { Env } from '../config/env.js';

export interface MessagePush {
  titre: string;
  corps: string;
  /** Lu par l'application pour ouvrir le bon écran et afficher le texte dans la langue du vendeur. */
  donnees: Record<string, string>;
}

/**
 * Push par Firebase Cloud Messaging. Sans FIREBASE_CREDENTIALS_FILE, les messages
 * sont seulement affichés dans les logs (développement).
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private messaging?: Promise<Messaging>;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Envoie le message ; renvoie les jetons refusés par Firebase (téléphone désinstallé, jeton expiré). */
  async envoyer(jetons: string[], message: MessagePush): Promise<string[]> {
    if (jetons.length === 0) return [];
    const fichier = this.config.get('FIREBASE_CREDENTIALS_FILE', { infer: true });
    if (!fichier) {
      this.logger.log(`Push (non configuré) → ${jetons.length} téléphone(s) : ${message.titre} · ${message.corps}`);
      return [];
    }

    const messaging = await (this.messaging ??= this.initialiser(fichier));
    const refuses: string[] = [];
    // FCM accepte 500 jetons par envoi.
    for (let i = 0; i < jetons.length; i += 500) {
      const lot = jetons.slice(i, i + 500);
      const resultat = await messaging.sendEachForMulticast({
        tokens: lot,
        notification: { title: message.titre, body: message.corps },
        data: message.donnees,
        android: { priority: 'high' },
      });
      resultat.responses.forEach((r, index) => {
        const code = r.error?.code;
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          refuses.push(lot[index]);
        }
      });
    }
    return refuses;
  }

  private async initialiser(fichier: string): Promise<Messaging> {
    const { cert, initializeApp } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');
    const compte = JSON.parse(await readFile(fichier, 'utf8'));
    return getMessaging(initializeApp({ credential: cert(compte) }, 'pata'));
  }
}
