import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { BullModule } from '@nestjs/bullmq';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BiensModule } from './biens/biens.module.js';
import { CarnetModule } from './carnet/carnet.module.js';
import { CommandesModule } from './commandes/commandes.module.js';
import { validateEnv, type Env } from './config/env.js';
import { DemandesModule } from './demandes/demandes.module.js';
import { LimiteModule } from './limite/limite.module.js';
import { LogementModule } from './logement/logement.module.js';
import { MarchesModule } from './marches/marches.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ProduitsModule } from './produits/produits.module.js';
import { RechercheModule } from './recherche/recherche.module.js';
import { RecommandationsModule } from './recommandations/recommandations.module.js';
import { SanteModule } from './sante/sante.module.js';
import { SignalementsModule } from './signalements/signalements.module.js';
import { StocksModule } from './stocks/stocks.module.js';
import { VendeursModule } from './vendeurs/vendeurs.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        db: drizzle({ connection: config.get('DATABASE_URL', { infer: true }) }),
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        connection: { url: config.get('REDIS_URL', { infer: true }) },
      }),
    }),
    // Jetons valables 30 jours sans renouvellement : les vendeurs ne doivent pas
    // redemander un code SMS (qui coûte) chaque semaine. À revoir avant la production.
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: { key: config.get('JWT_SECRET', { infer: true }), ttl: '30d' },
        refreshToken: false,
      }),
    }),
    LimiteModule, // après AuthenticationModule (voir limite.module.ts)
    SanteModule,
    AuthModule,
    MarchesModule,
    VendeursModule,
    BiensModule, // métiers, étape 2 : maisons à louer, maisons et terrains à vendre
    LogementModule, // métiers, étape 3 : « je cherche une maison », réponses des commissionnaires
    ProduitsModule,
    StocksModule,
    RechercheModule,
    DemandesModule,
    NotificationsModule,
    RecommandationsModule, // étape 2 : dépannages, notes, badge, primes
    CommandesModule, // étape 3 : commandes groupées
    AdminModule, // étape 3 : marchés, catégories, modération, tableaux de bord
    CarnetModule, // ajout du 4 décembre 2026 : crédits des clients, prêts entre vendeurs
    SignalementsModule, // « Signaler » une photo ou un vendeur, traité dans l'administration
  ],
})
export class AppModule {}
