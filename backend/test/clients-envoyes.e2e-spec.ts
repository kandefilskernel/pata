/**
 * GET /notifications/clients-envoyes : ce que l'application demande toutes les 15 secondes pour faire
 * vibrer le téléphone quand un collègue envoie un client. Contre une vraie base neuve, supprimée après.
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { TokenService } from '@nestjs/authentication';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import request from 'supertest';
import { demandes, marches, notifications, produits, recommandations, vendeurs } from '../src/db/schema.js';

const URL_DEV = process.env.DATABASE_URL ?? 'postgres://pata:pata@localhost:5442/pata';
const NOM_BASE = `pata_e2e_clients_${randomUUID().slice(0, 8)}`;
const URL_TEST = URL_DEV.replace(/\/[^/]+$/, `/${NOM_BASE}`);

async function surServeur(requete: string) {
  const client = new Client({ connectionString: URL_DEV });
  await client.connect();
  try {
    await client.query(requete);
  } finally {
    await client.end();
  }
}

let app: NestExpressApplication;
const db = drizzle({ connection: URL_TEST });
const ids = { marche: randomUUID(), rose: randomUUID(), neema: randomUUID(), tomates: randomUUID() };
const jetons: Record<string, string> = {};
const http = () => request(app.getHttpServer());
const en = (qui: 'rose' | 'neema') => ({ authorization: `Bearer ${jetons[qui]}` });

/** Neema envoie un client à Rose : la recommandation et le message de Rose. */
async function envoyerClient(options: { avecDemande?: boolean; ilYA?: number } = {}) {
  const demandeId = options.avecDemande ? randomUUID() : null;
  if (demandeId) await db.insert(demandes).values({ id: demandeId, vendeurId: ids.neema, produitId: ids.tomates });
  const recommandationId = randomUUID();
  await db.insert(recommandations).values({
    id: recommandationId,
    demandeId,
    vendeurSourceId: ids.neema,
    vendeurDestinationId: ids.rose,
  });
  const [notification] = await db
    .insert(notifications)
    .values({
      vendeurId: ids.rose,
      type: 'recommandation',
      recommandationId,
      creeLe: new Date(Date.now() - (options.ilYA ?? 0)),
    })
    .returning();
  return { recommandationId, notificationId: notification!.id };
}

beforeAll(async () => {
  await surServeur(`create database ${NOM_BASE}`);
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '..', 'drizzle') });
  await db.insert(marches).values({ id: ids.marche, nom: 'Mzee Kabila', ville: 'Lubumbashi' });
  await db.insert(vendeurs).values([
    { id: ids.rose, telephone: '+243810000021', nom: 'Mama Rose', marcheId: ids.marche, reseauActif: true },
    { id: ids.neema, telephone: '+243810000022', nom: 'Mama Neema', marcheId: ids.marche, reseauActif: true, emplacement: 'Allée B' },
  ]);
  await db.insert(produits).values({ id: ids.tomates, nom: 'Tomates' });

  process.env.DATABASE_URL = URL_TEST;
  process.env.REDIS_URL = 'redis://localhost:6389/8'; // ni le serveur de développement, ni les autres tests
  const { AppModule } = await import('../src/app.module.js');
  const { configurerApp } = await import('../src/configurer-app.js');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication<NestExpressApplication>({ logger: false });
  configurerApp(app);
  await app.init();

  const tokens = app.get(TokenService);
  jetons.rose = (await tokens.issue(ids.rose)).accessToken;
  jetons.neema = (await tokens.issue(ids.neema)).accessToken;
}, 60_000);

afterAll(async () => {
  await app?.close();
  await db.$client.end();
  await surServeur(`drop database if exists ${NOM_BASE} with (force)`);
});

describe('clients envoyés', () => {
  it('donne le client qui vient d’arriver, avec qui l’envoie et pour quoi', async () => {
    const { notificationId } = await envoyerClient({ avecDemande: true });
    const { body } = await http().get('/notifications/clients-envoyes').set(en('rose')).expect(200);
    expect(body).toEqual([{ id: notificationId, nom: 'Mama Neema', emplacement: 'Allée B', produit: 'Tomates' }]);
    // Celle qui envoie ne reçoit rien.
    const envoyeuse = await http().get('/notifications/clients-envoyes').set(en('neema')).expect(200);
    expect(envoyeuse.body).toEqual([]);
  });

  it('ne fait plus vibrer une fois le message lu ou la vente confirmée', async () => {
    const lu = await envoyerClient();
    const confirme = await envoyerClient();
    await http().post(`/notifications/${lu.notificationId}/lue`).set(en('rose')).expect(204);
    await db.update(recommandations).set({ confirmee: true }).where(eq(recommandations.id, confirme.recommandationId));

    const { body } = await http().get('/notifications/clients-envoyes').set(en('rose')).expect(200);
    const vus = body.map((c: { id: string }) => c.id);
    expect(vus).not.toContain(lu.notificationId);
    expect(vus).not.toContain(confirme.notificationId);
  });

  it('oublie un client envoyé il y a plus de 10 minutes', async () => {
    const ancien = await envoyerClient({ ilYA: 11 * 60_000 });
    const { body } = await http().get('/notifications/clients-envoyes').set(en('rose')).expect(200);
    expect(body.map((c: { id: string }) => c.id)).not.toContain(ancien.notificationId);
  });

  it('demande d’être connecté', async () => {
    await http().get('/notifications/clients-envoyes').expect(401);
  });
});
