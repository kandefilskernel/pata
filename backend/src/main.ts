import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configurerApp } from './configurer-app.js';

async function bootstrap() {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new ConsoleLogger({ json: production, redact: ['authorization', 'code', 'jeton'] }),
  });
  configurerApp(app);

  const server = app.getHttpServer();
  // Plus long que l'équilibreur de charge, pour éviter des erreurs 502 aléatoires.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
await bootstrap();
