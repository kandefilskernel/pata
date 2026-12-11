/**
 * Remise du pot : l'organisatrice remet ce qu'elle a collecté au bénéficiaire du tour, avec une preuve ;
 * le bénéficiaire confirme, le tour est clos. Contre une vraie base neuve, supprimée après.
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
import { cotisations, likelembas, marches, membresLikelemba, paiementsLikelemba, toursLikelemba, vendeurs } from '../src/db/schema.js';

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

type Qui = 'rose' | 'neema' | 'furaha' | 'esther' | 'equipe' | 'lecteur';
let app: NestExpressApplication;
const db = drizzle({ connection: URL_TEST });
const ids = { marche: randomUUID(), rose: randomUUID(), neema: randomUUID(), furaha: randomUUID(), esther: randomUUID(), equipe: randomUUID(), lecteur: randomUUID() };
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
    { id: ids.equipe, telephone: '+243810000035', nom: 'Équipe Pata', role: 'admin', niveauAdmin: 'moderation' },
    { id: ids.lecteur, telephone: '+243810000036', nom: 'Lecteur Pata', role: 'admin', niveauAdmin: 'lecture' },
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
  for (const qui of ['rose', 'neema', 'furaha', 'esther', 'equipe', 'lecteur'] as const) {
    jetons[qui] = (await tokens.issue(ids[qui])).accessToken;
  }
}, 60_000);

afterAll(async () => {
  await app?.close();
  await db.$client.end();
  await surServeur(`drop database if exists ${NOM_BASE} with (force)`);
});

const PAYS = 5000;

/** Commencée hier, un tour par jour : aujourd'hui c'est le tour 2, celui de Neema. Furaha cotise pour Rose, qui l'a confirmé. */
async function tontineAvecCotisation() {
  const id = randomUUID();
  await db.insert(likelembas).values({
    id,
    nom: 'Pot',
    createurId: ids.rose,
    montant: PAYS,
    frequence: 'jour',
    debut: jourDuTour(jourLocal(), 'jour', 0),
  });
  await db.insert(membresLikelemba).values([
    { likelembaId: id, vendeurId: ids.rose, ordre: 1 },
    { likelembaId: id, vendeurId: ids.neema, ordre: 2 },
    { likelembaId: id, vendeurId: ids.furaha, ordre: 3 },
  ]);
  await db.insert(toursLikelemba).values([
    { likelembaId: id, tour: 1, vendeurId: ids.rose },
    { likelembaId: id, tour: 2, vendeurId: ids.neema },
    { likelembaId: id, tour: 3, vendeurId: ids.furaha },
  ]);
  const pid = randomUUID();
  await http()
    .post(`/likelembas/${id}/paiements`)
    .set(en('furaha'))
    .send({ id: pid, tour: 2, receveurId: ids.rose, mode: 'especes', montant: PAYS, devise: 'CDF', dateDeclarationLocal: new Date().toISOString() })
    .expect(201);
  await http().post(`/likelembas/paiements/${pid}/confirmation`).set(en('rose')).send({ recu: true }).expect(201);
  return id;
}

const vue = async (qui: Qui, id: string) => {
  const { body } = await http().get('/likelembas').set(en(qui)).expect(200);
  return body.find((x: { id: string }) => x.id === id);
};

describe('remise du pot', () => {
  it('Rose remet à Neema, Neema confirme : le tour est clos', async () => {
    const id = await tontineAvecCotisation();
    const avant = await vue('rose', id);
    expect(avant.potsARemettre).toEqual([
      expect.objectContaining({ tour: 2, beneficiaire: 'Mama Neema', montant: PAYS, statut: 'a_remettre' }),
    ]);

    const { body: declaree } = await http()
      .post(`/likelembas/${id}/remises`)
      .set(en('rose'))
      .send({ tour: 2, beneficiaireId: ids.neema, mode: 'mobile_money', operateur: 'mpesa', referenceTransaction: 'ab12cd34ef' })
      .expect(201);
    expect(declaree.potsARemettre[0]).toMatchObject({ statut: 'declaree' });
    // Tout le groupe voit la remise, avec sa preuve.
    const remise = (await vue('furaha', id)).remises[0];
    expect(remise).toMatchObject({ tour: 2, montant: PAYS, statut: 'declaree', referenceTransaction: 'AB12CD34EF', beneficiaire: 'Mama Neema' });

    // Pas deux fois en attente, et seule Neema confirme.
    await http().post(`/likelembas/${id}/remises`).set(en('rose')).send({ tour: 2, beneficiaireId: ids.neema, mode: 'especes' }).expect(409);
    await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('furaha')).send({ recu: true }).expect(403);
    await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('rose')).send({ recu: true }).expect(403);

    const { body: close } = await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('neema')).send({ recu: true }).expect(201);
    expect(close.potsARemettre).toEqual([]);
    expect(close.remises[0]).toMatchObject({ statut: 'recue' });
    expect(close.remises[0].recueLe).toBeTruthy();
    await http().post(`/likelembas/${id}/remises`).set(en('rose')).send({ tour: 2, beneficiaireId: ids.neema, mode: 'especes' }).expect(409);
  });

  it('« Je n’ai pas reçu » : l’organisatrice redéclare avec une nouvelle preuve', async () => {
    const id = await tontineAvecCotisation();
    await http()
      .post(`/likelembas/${id}/remises`)
      .set(en('rose'))
      .send({ tour: 2, beneficiaireId: ids.neema, mode: 'mobile_money', operateur: 'airtel', referenceTransaction: 'ZZ99YY88XX' })
      .expect(201);
    const [remise] = (await vue('neema', id)).remises;
    const { body: refus } = await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('neema')).send({ recu: false }).expect(201);
    expect(refus.remises[0]).toMatchObject({ statut: 'contestee' });
    expect(refus.potsARemettre[0]).toMatchObject({ statut: 'contestee' });

    // La même référence ne sert pas deux fois ; une nouvelle remet le compteur à « déclarée ».
    await http().post(`/likelembas/${id}/remises`).set(en('rose')).send({ tour: 2, beneficiaireId: ids.neema, mode: 'mobile_money', operateur: 'airtel', referenceTransaction: 'ZZ99YY88XX' }).expect(409);
    const { body: redeclaree } = await http()
      .post(`/likelembas/${id}/remises`)
      .set(en('rose'))
      .send({ tour: 2, beneficiaireId: ids.neema, mode: 'especes' })
      .expect(201);
    expect(redeclaree.remises[0]).toMatchObject({ statut: 'declaree', mode: 'especes' });
    // « Finalement, j'ai reçu » après un refus reste possible.
    await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('neema')).send({ recu: true }).expect(201);
    expect((await vue('rose', id)).remises[0]).toMatchObject({ statut: 'recue' });
  });

  it('refuse ce qui n’a pas de sens', async () => {
    const id = await tontineAvecCotisation();
    const remettre = (qui: Qui, corps: Record<string, unknown>) => http().post(`/likelembas/${id}/remises`).set(en(qui)).send(corps);
    // Seule l'organisatrice remet.
    await remettre('furaha', { tour: 2, beneficiaireId: ids.neema, mode: 'especes' }).expect(403);
    // Pas à quelqu'un qui ne reçoit pas à ce tour, ni à elle-même.
    await remettre('rose', { tour: 2, beneficiaireId: ids.furaha, mode: 'especes' }).expect(400);
    await remettre('rose', { tour: 1, beneficiaireId: ids.rose, mode: 'especes' }).expect(400);
    // Tour 3 pas encore commencé ; tour 1 sans cotisation validée : rien à remettre.
    await remettre('rose', { tour: 3, beneficiaireId: ids.furaha, mode: 'especes' }).expect(400);
    // Mobile Money sans référence.
    await remettre('rose', { tour: 2, beneficiaireId: ids.neema, mode: 'mobile_money', operateur: 'mpesa' }).expect(400);
  });

  it('le groupe n’avance pas tant que le pot du tour d’avant n’est pas confirmé', async () => {
    const id = await tontineAvecCotisation();
    // Le tour 2 est remis ? Pas encore. On recule le début d'un jour : aujourd'hui c'est le tour 3, celui de Furaha.
    await db.update(likelembas).set({ debut: jourDuTour(jourLocal(), 'jour', -1) }).where(eq(likelembas.id, id));
    const cotisation = () => ({
      id: randomUUID(),
      tour: 3,
      receveurId: ids.furaha,
      mode: 'especes',
      montant: PAYS,
      devise: 'CDF',
      dateDeclarationLocal: new Date().toISOString(),
    });
    await http().post(`/likelembas/${id}/paiements`).set(en('neema')).send(cotisation()).expect(409);
    await http().put(`/likelembas/${id}/cotisations`).set(en('rose')).send({ vendeurId: ids.neema, tour: 3, paye: true }).expect(409);

    await http().post(`/likelembas/${id}/remises`).set(en('rose')).send({ tour: 2, beneficiaireId: ids.neema, mode: 'especes' }).expect(201);
    const [remise] = (await vue('neema', id)).remises;
    // Déclaré mais pas confirmé : toujours bloqué.
    await http().post(`/likelembas/${id}/paiements`).set(en('neema')).send(cotisation()).expect(409);
    await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('neema')).send({ recu: true }).expect(201);
    await http().post(`/likelembas/${id}/paiements`).set(en('neema')).send(cotisation()).expect(201);
  });

  it('l’équipe Pata tranche quand le bénéficiaire conteste : le groupe repart', async () => {
    const id = await tontineAvecCotisation();
    await db.update(likelembas).set({ debut: jourDuTour(jourLocal(), 'jour', -1) }).where(eq(likelembas.id, id));
    await http().post(`/likelembas/${id}/remises`).set(en('rose')).send({ tour: 2, beneficiaireId: ids.neema, mode: 'especes' }).expect(201);
    const [remise] = (await vue('neema', id)).remises;
    await http().post(`/likelembas/remises/${remise.id}/confirmation`).set(en('neema')).send({ recu: false }).expect(201);

    // La liste de l'équipe montre le désaccord ; un membre ordinaire ou un simple lecteur ne peut pas trancher.
    const { body: liste } = await http().get('/admin/remises').set(en('lecteur')).expect(200);
    expect(liste.elements).toContainEqual(expect.objectContaining({ id: remise.id, groupe: 'Pot', beneficiaire: 'Mama Neema', statut: 'contestee' }));
    await http().post(`/admin/remises/${remise.id}/trancher`).set(en('rose')).send({ decision: 'valider', note: 'Je tranche' }).expect(403);
    await http().post(`/admin/remises/${remise.id}/trancher`).set(en('lecteur')).send({ decision: 'valider', note: 'Je tranche' }).expect(403);
    await http().post(`/admin/remises/${remise.id}/trancher`).set(en('equipe')).send({ decision: 'valider' }).expect(400); // la note est obligatoire

    // Rejeter : la remise reste en désaccord, le groupe reste bloqué.
    await http().post(`/admin/remises/${remise.id}/trancher`).set(en('equipe')).send({ decision: 'rejeter', note: 'Pas de preuve' }).expect(200);
    const cotisation = { id: randomUUID(), tour: 3, receveurId: ids.furaha, mode: 'especes', montant: PAYS, devise: 'CDF', dateDeclarationLocal: new Date().toISOString() };
    await http().post(`/likelembas/${id}/paiements`).set(en('neema')).send(cotisation).expect(409);

    // Valider : le pot est clos, marqué « tranché par l'équipe », et le groupe continue.
    await http().post(`/admin/remises/${remise.id}/trancher`).set(en('equipe')).send({ decision: 'valider', note: 'Les deux ont été entendues' }).expect(200);
    expect((await vue('furaha', id)).remises[0]).toMatchObject({ statut: 'recue', trancheParEquipe: true });
    await http().post(`/likelembas/${id}/paiements`).set(en('neema')).send(cotisation).expect(201);
    await http().post(`/admin/remises/${remise.id}/trancher`).set(en('equipe')).send({ decision: 'rejeter', note: 'Trop tard' }).expect(409);
  });
});
