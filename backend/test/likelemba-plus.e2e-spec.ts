/**
 * Likelemba : tirage au sort, échange de tours, remplacement d'un membre, caisse sociale, amende
 * et nouveau cycle. Contre une vraie base neuve, supprimée après.
 */
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { TokenService } from '@nestjs/authentication';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import request from 'supertest';
import { jourDuTour } from '../src/carnet/calendrier-likelemba.js';
import { jourLocal } from '../src/carnet/etat-credit.js';
import { cotisations, likelembas, marches, membresLikelemba, vendeurs } from '../src/db/schema.js';

const URL_DEV = process.env.DATABASE_URL ?? 'postgres://pata:pata@localhost:5442/pata';
const NOM_BASE = `pata_e2e_likelemba_${randomUUID().slice(0, 8)}`;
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

type Qui = 'rose' | 'neema' | 'furaha' | 'esther';
let app: NestExpressApplication;
const db = drizzle({ connection: URL_TEST });
const ids = { marche: randomUUID(), rose: randomUUID(), neema: randomUUID(), furaha: randomUUID(), esther: randomUUID() };
const jetons: Record<string, string> = {};
const http = () => request(app.getHttpServer());
const en = (qui: Qui) => ({ authorization: `Bearer ${jetons[qui]}` });
const demain = () => jourDuTour(jourLocal(), 'jour', 2);

interface Membre {
  id: string;
  ordre: number;
  amende: { jours: number; montant: number } | null;
}

/** Rose organise une likelemba avec Neema et Furaha, qui commence demain. */
async function creer(options: Record<string, unknown> = {}) {
  const { body } = await http()
    .post('/likelembas')
    .set(en('rose'))
    .send({
      id: randomUUID(),
      nom: 'Likelemba des tomates',
      montant: 5000,
      frequence: 'semaine',
      debut: demain(),
      membres: [ids.rose, ids.neema, ids.furaha],
      ...options,
    })
    .expect(201);
  return body;
}

const ordreDe = (likelemba: { membres: Membre[] }, id: string) => likelemba.membres.find((m) => m.id === id)?.ordre;

beforeAll(async () => {
  await surServeur(`create database ${NOM_BASE}`);
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '..', 'drizzle') });
  await db.insert(marches).values({ id: ids.marche, nom: 'Mzee Kabila', ville: 'Lubumbashi' });
  await db.insert(vendeurs).values([
    { id: ids.rose, telephone: '+243810000031', nom: 'Mama Rose', marcheId: ids.marche, reseauActif: true },
    { id: ids.neema, telephone: '+243810000032', nom: 'Mama Neema', marcheId: ids.marche, reseauActif: true },
    { id: ids.furaha, telephone: '+243810000033', nom: 'Mama Furaha', marcheId: ids.marche, reseauActif: true },
    { id: ids.esther, telephone: '+243810000034', nom: 'Mama Esther', marcheId: ids.marche, reseauActif: true },
  ]);

  process.env.DATABASE_URL = URL_TEST;
  process.env.REDIS_URL = 'redis://localhost:6389/9'; // ni le serveur de développement, ni les autres tests
  const { AppModule } = await import('../src/app.module.js');
  const { configurerApp } = await import('../src/configurer-app.js');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication<NestExpressApplication>({ logger: false });
  configurerApp(app);
  await app.init();

  const tokens = app.get(TokenService);
  for (const qui of ['rose', 'neema', 'furaha', 'esther'] as const) {
    jetons[qui] = (await tokens.issue(ids[qui])).accessToken;
  }
}, 60_000);

afterAll(async () => {
  await app?.close();
  await db.$client.end();
  await surServeur(`drop database if exists ${NOM_BASE} with (force)`);
});

describe('tirage au sort', () => {
  it('le serveur tire l’ordre : tout le monde a un tour, une seule fois', async () => {
    const l = await creer({ tirage: true });
    expect(l.ordreTire).toBe(true);
    expect(l.membres.map((m: Membre) => m.ordre).sort()).toEqual([1, 2, 3]);
  });
});

describe('échanger son tour', () => {
  it('Neema demande, Furaha accepte : les deux tours sont inversés', async () => {
    const l = await creer();
    const { body: demande } = await http()
      .post(`/likelembas/${l.id}/echanges`)
      .set(en('neema'))
      .send({ avecId: ids.furaha, motif: 'Frais scolaires' })
      .expect(201);
    const echange = demande.echanges[0];
    expect(echange).toMatchObject({ demandeur: 'Mama Neema', autre: 'Mama Furaha', statut: 'en_attente' });

    // Un deuxième échange avec les mêmes attend la réponse du premier.
    await http().post(`/likelembas/${l.id}/echanges`).set(en('rose')).send({ avecId: ids.neema }).expect(409);
    // Seule Furaha peut répondre.
    await http().post(`/likelembas/${l.id}/echanges/${echange.id}/reponse`).set(en('neema')).send({ accepte: true }).expect(403);

    const { body: apres } = await http()
      .post(`/likelembas/${l.id}/echanges/${echange.id}/reponse`)
      .set(en('furaha'))
      .send({ accepte: true })
      .expect(200);
    expect(ordreDe(apres, ids.neema)).toBe(3);
    expect(ordreDe(apres, ids.furaha)).toBe(2);
    expect(apres.echanges[0].statut).toBe('accepte');
  });

  it('refusé ou annulé : rien ne change', async () => {
    const l = await creer();
    const { body } = await http().post(`/likelembas/${l.id}/echanges`).set(en('neema')).send({ avecId: ids.furaha }).expect(201);
    const { body: refuse } = await http()
      .post(`/likelembas/${l.id}/echanges/${body.echanges[0].id}/reponse`)
      .set(en('furaha'))
      .send({ accepte: false })
      .expect(200);
    expect(ordreDe(refuse, ids.neema)).toBe(2);
    expect(refuse.echanges[0].statut).toBe('refuse');

    const { body: autre } = await http().post(`/likelembas/${l.id}/echanges`).set(en('neema')).send({ avecId: ids.rose }).expect(201);
    const enAttente = autre.echanges.find((e: { statut: string }) => e.statut === 'en_attente');
    const { body: annule } = await http().post(`/likelembas/${l.id}/echanges/${enAttente.id}/annuler`).set(en('neema')).expect(200);
    expect(annule.echanges.find((e: { id: string }) => e.id === enAttente.id).statut).toBe('annule');
  });

  it('pas avec quelqu’un qui n’est pas membre', async () => {
    const l = await creer();
    await http().post(`/likelembas/${l.id}/echanges`).set(en('neema')).send({ avecId: ids.esther }).expect(404);
  });
});

describe('remplacer un membre', () => {
  it('Esther prend la place et le tour de Furaha, qui ne voit plus la likelemba', async () => {
    const l = await creer();
    // Un échange accepté avant le départ de Furaha garde son nom dans l'historique.
    const { body: demande } = await http().post(`/likelembas/${l.id}/echanges`).set(en('neema')).send({ avecId: ids.furaha }).expect(201);
    await http()
      .post(`/likelembas/${l.id}/echanges/${demande.echanges[0].id}/reponse`)
      .set(en('furaha'))
      .send({ accepte: true })
      .expect(200);
    await http().post(`/likelembas/${l.id}/remplacer`).set(en('neema')).send({ sortantId: ids.furaha, remplacanteId: ids.esther }).expect(403);
    const { body } = await http()
      .post(`/likelembas/${l.id}/remplacer`)
      .set(en('rose'))
      .send({ sortantId: ids.furaha, remplacanteId: ids.esther })
      .expect(200);
    expect(ordreDe(body, ids.esther)).toBe(2);
    expect(body.echanges[0]).toMatchObject({ demandeur: 'Mama Neema', autre: 'Mama Furaha', statut: 'accepte' });
    expect(ordreDe(body, ids.furaha)).toBeUndefined();
    expect(body.remplacements).toEqual([expect.objectContaining({ sortante: 'Mama Furaha', remplacante: 'Mama Esther', ordre: 2 })]);
    expect(body.membres.find((m: Membre) => m.id === ids.esther).reglesAcceptees).toBe(false);

    const furaha = await http().get('/likelembas').set(en('furaha')).expect(200);
    expect(furaha.body.map((x: { id: string }) => x.id)).not.toContain(l.id);
    const esther = await http().get('/likelembas').set(en('esther')).expect(200);
    expect(esther.body.map((x: { id: string }) => x.id)).toContain(l.id);
  });
});

describe('caisse sociale', () => {
  it('chaque cotisation notée la remplit ; on ne donne pas plus que ce qu’il y a', async () => {
    const l = await creer({ caisseSociale: 500 });
    expect(l.caisseSociale).toMatchObject({ parTour: 500, entrees: 0, solde: 0 });
    await db.insert(cotisations).values([
      { likelembaId: l.id, tour: 1, vendeurId: ids.neema },
      { likelembaId: l.id, tour: 1, vendeurId: ids.furaha },
    ]);
    const sortie = { beneficiaireId: ids.neema, motif: 'Deuil' };
    await http().post(`/likelembas/${l.id}/caisse-sociale/sorties`).set(en('rose')).send({ ...sortie, montant: 1500 }).expect(400);
    await http().post(`/likelembas/${l.id}/caisse-sociale/sorties`).set(en('neema')).send({ ...sortie, montant: 600 }).expect(403);
    const { body } = await http()
      .post(`/likelembas/${l.id}/caisse-sociale/sorties`)
      .set(en('rose'))
      .send({ ...sortie, montant: 600 })
      .expect(201);
    expect(body.caisseSociale).toMatchObject({ entrees: 1000, solde: 400 });
    expect(body.caisseSociale.sorties).toEqual([expect.objectContaining({ beneficiaire: 'Mama Neema', montant: 600, motif: 'Deuil' })]);
  });

  it('pas de sortie sans caisse sociale', async () => {
    const l = await creer();
    await http()
      .post(`/likelembas/${l.id}/caisse-sociale/sorties`)
      .set(en('rose'))
      .send({ beneficiaireId: ids.neema, montant: 100, motif: 'Maladie' })
      .expect(400);
  });
});

describe('amende et nouveau cycle', () => {
  /** Une likelemba journalière commencée il y a [joursAvant] jours, déjà en base. */
  async function ancienne(joursAvant: number, options: Partial<typeof likelembas.$inferInsert> = {}) {
    const id = randomUUID();
    await db.insert(likelembas).values({
      id,
      nom: 'Ancienne',
      createurId: ids.rose,
      montant: 1000,
      frequence: 'jour',
      debut: jourDuTour(jourLocal(), 'jour', 1 - joursAvant),
      ...options,
    });
    await db.insert(membresLikelemba).values([
      { likelembaId: id, vendeurId: ids.rose, ordre: 1 },
      { likelembaId: id, vendeurId: ids.neema, ordre: 2 },
    ]);
    return id;
  }

  it('compte l’amende de qui n’a pas cotisé', async () => {
    // Commencée hier : tour 1 hier (Rose reçoit), tour 2 aujourd'hui. Neema n'a pas payé hier.
    const id = await ancienne(1, { amendeParJour: 200 });
    const { body } = await http().get('/likelembas').set(en('rose')).expect(200);
    const l = body.find((x: { id: string }) => x.id === id);
    expect(l.membres.find((m: Membre) => m.id === ids.neema).amende).toEqual({ jours: 1, montant: 200 });
    expect(l.membres.find((m: Membre) => m.id === ids.rose).amende).toEqual({ jours: 0, montant: 0 });
    // Rose a reçu au tour 1 : ce n'est pas un tour « pas cotisé » pour elle.
    expect(l.membres.find((m: Membre) => m.id === ids.rose).toursEnRetard).toEqual([]);
    expect(l.membres.find((m: Membre) => m.id === ids.neema).toursEnRetard).toEqual([1]);
  });

  it('nouveau cycle seulement quand le précédent est fini', async () => {
    const enCours = await ancienne(1);
    await http()
      .post('/likelembas')
      .set(en('rose'))
      .send({ id: randomUUID(), nom: 'Suite', montant: 1000, frequence: 'jour', debut: demain(), membres: [ids.rose, ids.neema], precedenteId: enCours })
      .expect(400);

    const finie = await ancienne(5, { cycle: 2 });
    const suite = await creer({ precedenteId: finie });
    expect(suite).toMatchObject({ cycle: 3, precedenteId: finie });
    const [enBase] = await db.select().from(likelembas).where(and(eq(likelembas.id, suite.id), eq(likelembas.cycle, 3)));
    expect(enBase).toBeDefined();
  });
});
