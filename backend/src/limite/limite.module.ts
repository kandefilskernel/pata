import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

/**
 * Limite de requêtes. Importé APRÈS AuthenticationModule : les gardes globales s'exécutent
 * dans l'ordre des modules, donc le vendeur connecté est déjà connu et compté séparément.
 * Les compteurs sont en mémoire : avec plusieurs serveurs, il faudra un stockage Redis.
 */
@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 120 }],
      getTracker: (req) => (req.user ? `vendeur:${req.user.id}` : `ip:${req.ip}`),
    }),
  ],
  providers: [ThrottlerGuard, { provide: APP_GUARD, useExisting: ThrottlerGuard }],
})
export class LimiteModule {}
