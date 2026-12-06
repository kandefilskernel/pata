import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import type { Env } from '../config/env.js';
import type { Database } from '../db/database.js';
import { codesSms } from '../db/schema.js';
import { SmsProvider } from '../sms/sms.provider.js';

const DUREE_CODE_MS = 5 * 60_000;
const ESSAIS_MAX = 5;
const ENVOIS_MAX = 3;
const FENETRE_ENVOIS_MS = 15 * 60_000;

/** Codes de connexion envoyés par SMS (section 11 : vérification du numéro). */
@Injectable()
export class CodesService {
  private readonly secret: string;

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly sms: SmsProvider,
    config: ConfigService<Env, true>,
  ) {
    this.secret = config.get('JWT_SECRET', { infer: true });
  }

  /** Envoie un nouveau code ; au plus 3 envois par numéro et par quart d'heure (les SMS coûtent). */
  async envoyer(telephone: string): Promise<void> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const fenetreFinie = sql`${codesSms.fenetreDebut} < now() - make_interval(secs => ${FENETRE_ENVOIS_MS / 1000})`;

    // Un seul ordre SQL : deux demandes simultanées ne peuvent pas dépasser la limite.
    const [ligne] = await this.db
      .insert(codesSms)
      .values({ telephone, codeHash: this.hacher(telephone, code), expireLe: new Date(Date.now() + DUREE_CODE_MS) })
      .onConflictDoUpdate({
        target: codesSms.telephone,
        set: {
          codeHash: sql`excluded.code_hash`,
          expireLe: sql`excluded.expire_le`,
          essais: 0,
          envois: sql`case when ${fenetreFinie} then 1 else ${codesSms.envois} + 1 end`,
          fenetreDebut: sql`case when ${fenetreFinie} then now() else ${codesSms.fenetreDebut} end`,
        },
        setWhere: sql`${codesSms.envois} < ${ENVOIS_MAX} or ${fenetreFinie}`,
      })
      .returning({ telephone: codesSms.telephone });

    if (!ligne) {
      throw new HttpException('Trop de codes demandés. Réessayez dans un quart d’heure.', HttpStatus.TOO_MANY_REQUESTS);
    }
    await this.sms.envoyer(telephone, `Pata Leo : votre code est ${code}. Il expire dans 5 minutes.`);
  }

  /** Vrai si le code est bon ; un code ne sert qu'une fois et supporte 5 essais. */
  async verifier(telephone: string, code: string): Promise<boolean> {
    const [ligne] = await this.db
      .update(codesSms)
      .set({ essais: sql`${codesSms.essais} + 1` })
      .where(and(eq(codesSms.telephone, telephone), lt(codesSms.essais, ESSAIS_MAX), gt(codesSms.expireLe, new Date())))
      .returning({ codeHash: codesSms.codeHash });
    if (!ligne) return false;

    const attendu = Buffer.from(ligne.codeHash, 'hex');
    const recu = Buffer.from(this.hacher(telephone, code), 'hex');
    if (!timingSafeEqual(attendu, recu)) return false;

    // Usage unique : seule la requête qui supprime la ligne gagne.
    const supprimes = await this.db
      .delete(codesSms)
      .where(and(eq(codesSms.telephone, telephone), eq(codesSms.codeHash, ligne.codeHash)))
      .returning({ telephone: codesSms.telephone });
    return supprimes.length === 1;
  }

  private hacher(telephone: string, code: string): string {
    return createHmac('sha256', this.secret).update(`${telephone}:${code}`).digest('hex');
  }
}
