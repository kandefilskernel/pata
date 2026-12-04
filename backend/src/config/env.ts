import { z } from 'zod';

/** Variables d'environnement, validées au démarrage : une valeur manquante arrête le serveur tout de suite. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    JWT_SECRET: z
      .string()
      .refine((s) => Buffer.byteLength(s) >= 32, 'JWT_SECRET doit faire au moins 32 octets'),
    SMS_PROVIDER: z.enum(['console']).default('console'),
    FIREBASE_CREDENTIALS_FILE: z.string().optional().transform((v) => v || undefined),
    UPLOAD_DIR: z.string().default('uploads'),
    DEMANDE_EXPIRATION_MINUTES: z
      .string()
      .optional()
      .transform((v) => (v ? Number(v) : undefined))
      .pipe(z.number().int().positive().optional()),
    RAPPEL_STOCK_CRON: z.string().default('0 6 * * *'),
    // Crédits clients à encaisser et prêts à rendre le jour même (heure de Lubumbashi).
    ECHEANCES_CRON: z.string().default('0 7 * * *'),
    // Badge « Vendeur fiable » : note moyenne et nombre de notes minimum [À DÉFINIR].
    BADGE_NOTE_MIN: z.coerce.number().min(1).max(5).default(4),
    BADGE_NOTES_MIN: z.coerce.number().int().min(1).default(5),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  })
  .refine((env) => !(env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console'), {
    message: 'SMS_PROVIDER=console est réservé au développement : choisir un vrai fournisseur SMS',
    path: ['SMS_PROVIDER'],
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  return envSchema.parse(raw);
}
