import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { vendeurs, type Vendeur } from '../db/schema.js';

const scryptAsync = promisify(scrypt) as (mdp: string, sel: Buffer, longueur: number) => Promise<Buffer>;
const ESSAIS_MAX = 5;
const BLOCAGE_MS = 15 * 60_000;

export const PIN_REGEX = /^\d{4}$/;

/**
 * Le code SMS certifie le numéro ; le PIN à 4 chiffres sert ensuite à se connecter.
 * Haché avec scrypt et un sel propre à chaque compte ; 5 essais ratés bloquent la connexion 15 minutes.
 */
@Injectable()
export class PinService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async definir(vendeurId: string, pin: string): Promise<void> {
    const sel = randomBytes(16);
    const empreinte = await scryptAsync(pin, sel, 32);
    await this.db
      .update(vendeurs)
      .set({ pinHash: `${sel.toString('hex')}:${empreinte.toString('hex')}`, pinEssais: 0, pinBloqueJusqua: null })
      .where(eq(vendeurs.id, vendeurId));
  }

  /** Vérifie le PIN d'un compte ; lève 401 (ou 429 si bloqué). Un PIN juste remet le compteur à zéro. */
  async verifier(vendeur: Vendeur | null, pin: string): Promise<Vendeur> {
    const refus = new UnauthorizedException('Numéro ou PIN incorrect');
    if (!vendeur?.pinHash) throw refus;
    if (vendeur.pinBloqueJusqua && vendeur.pinBloqueJusqua > new Date()) {
      throw new HttpException('Trop d’essais. Réessayez dans un quart d’heure, ou recevez un code SMS.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const [selHex, empreinteHex] = vendeur.pinHash.split(':');
    const attendu = Buffer.from(empreinteHex, 'hex');
    const recu = await scryptAsync(pin, Buffer.from(selHex, 'hex'), attendu.length);
    if (timingSafeEqual(attendu, recu)) {
      if (vendeur.pinEssais > 0 || vendeur.pinBloqueJusqua) {
        await this.db.update(vendeurs).set({ pinEssais: 0, pinBloqueJusqua: null }).where(eq(vendeurs.id, vendeur.id));
      }
      return vendeur;
    }
    await this.db
      .update(vendeurs)
      .set({
        pinEssais: sql`case when ${vendeurs.pinEssais} + 1 >= ${ESSAIS_MAX} then 0 else ${vendeurs.pinEssais} + 1 end`,
        pinBloqueJusqua: sql`case when ${vendeurs.pinEssais} + 1 >= ${ESSAIS_MAX} then now() + make_interval(secs => ${BLOCAGE_MS / 1000}) else ${vendeurs.pinBloqueJusqua} end`,
      })
      .where(eq(vendeurs.id, vendeur.id));
    throw refus;
  }
}
