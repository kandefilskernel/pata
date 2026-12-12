/**
 * Demande « photo seule » : sans nom de produit, la photo suffit ; elle se rattache à l'« Article en photo ».
 * Contre une vraie base neuve, supprimée après.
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
import { demandes, marches, produits, vendeurs } from '../src/db/schema.js';

const URL_DEV = process.env.DATABASE_URL ?? 'postgres://pata:pata@localhost:5442/pata';
const NOM_BASE = `pata_e2e_photo_seule_${randomUUID().slice(0, 8)}`;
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

beforeAll(async () => {
  await surServeur(`create database ${NOM_BASE}`);
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '..', 'drizzle') });
  await db.insert(marches).values({ id: ids.marche, nom: 'Mzee Kabila', ville: 'Lubumbashi' });
  await db.insert(vendeurs).values([
    { id: ids.rose, telephone: '+243810000021', nom: 'Mama Rose', marcheId: ids.marche, reseauActif: true },
    { id: ids.neema, telephone: '+243810000022', nom: 'Mama Neema', marcheId: ids.marche, reseauActif: true, emplacement: 'Allée B' },
  ]);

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

describe('demande photo seule', () => {
  it('refuse une demande sans produit ni photo', async () => {
    await http().post('/demandes').set(en('neema')).send({ id: randomUUID(), diffuseeAuReseau: true }).expect(400);
  });

  it('accepte la photo seule et la rattache à l’« Article en photo », sans créer de doublon', async () => {
    const premiere = randomUUID();
    const seconde = randomUUID();
    await http()
      .post('/demandes')
      .set(en('neema'))
      .send({ id: premiere, diffuseeAuReseau: true, avecPhoto: true })
      .expect(201);
    await http()
      .post('/demandes')
      .set(en('rose'))
      .send({ id: seconde, diffuseeAuReseau: true, avecPhoto: true })
      .expect(201);

    const catalogue = await db.select().from(produits).where(eq(produits.nom, 'Article en photo'));
    expect(catalogue).toHaveLength(1);
    expect(catalogue[0]!.categorie).toBeNull(); // sans catégorie : part à tout le réseau
    const lignes = await db.select().from(demandes);
    expect(lignes.map((d) => d.produitId)).toEqual([catalogue[0]!.id, catalogue[0]!.id]);
  });

  it('garde une demande avec nom comme avant', async () => {
    const [tomates] = await db.insert(produits).values({ nom: 'Tomates' }).returning();
    await http()
      .post('/demandes')
      .set(en('neema'))
      .send({ id: randomUUID(), produitId: tomates!.id, diffuseeAuReseau: false })
      .expect(201);
  });
});
