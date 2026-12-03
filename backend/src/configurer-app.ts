import { resolve } from 'node:path';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Env } from './config/env.js';
import { FichiersService } from './fichiers/fichiers.service.js';

/** Réglages communs au serveur et aux tests (les tests n'exécutent pas main.ts). */
export function configurerApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.set('trust proxy', 1); // derrière l'équilibreur de charge : la vraie adresse du client
  app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }) }); // version web
  app.useStaticAssets(app.get(FichiersService, { strict: false }).dossierPublic, {
    prefix: '/fichiers/',
    maxAge: '30d',
    index: false,
  });
  // Page d'administration et tableaux de bord : /tableau/
  app.useStaticAssets(resolve(import.meta.dirname, '..', 'public'), { index: 'index.html', maxAge: '5m' });
  app.enableShutdownHooks();
}
