/**
 * Routes de l'administration contre une vraie base : une base PostgreSQL neuve pour ce fichier,
 * créée sur le serveur de développement (docker compose up -d), puis supprimée.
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
import {
  commandesGroupees,
  demandes,
  journalAdmin,
  likelembas,
  marches,
  membresLikelemba,
  notesAdmin,
  notifications,
  produits,
  stocks,
  toursLikelemba,
  vendeurs,
} from '../src/db/schema.js';

const URL_DEV = process.env.DATABASE_URL ?? 'postgres://pata:pata@localhost:5442/pata';
const NOM_BASE = `pata_e2e_admin_${randomUUID().slice(0, 8)}`;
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
const ids = {
  marcheA: randomUUID(),
  marcheB: randomUUID(),
  total: randomUUID(),
  moderateur: randomUUID(),
  lecteur: randomUUID(),
  comite: randomUUID(),
  vendeuse: randomUUID(),
  autre: randomUUID(),
  tomate: randomUUID(),
  tomates: randomUUID(),
  riz: randomUUID(),
};
const jetons: Record<string, string> = {};
const http = () => request(app.getHttpServer());
const en = (qui: string) => ({ authorization: `Bearer ${jetons[qui]}` });

beforeAll(async () => {
  await surServeur(`create database ${NOM_BASE}`);
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '..', 'drizzle') });

  await db.insert(marches).values([
    { id: ids.marcheA, nom: 'Mzee Kabila', ville: 'Lubumbashi' },
    { id: ids.marcheB, nom: 'Marché Central', ville: 'Kinshasa' },
  ]);
  await db.insert(vendeurs).values([
    { id: ids.total, telephone: '+243810000001', nom: 'Équipe totale', role: 'admin', niveauAdmin: 'total' },
    { id: ids.moderateur, telephone: '+243810000002', nom: 'Modératrice', role: 'admin', niveauAdmin: 'moderation' },
    { id: ids.lecteur, telephone: '+243810000003', nom: 'Lectrice', role: 'admin', niveauAdmin: 'lecture' },
    { id: ids.comite, telephone: '+243810000004', nom: 'Comité A', role: 'comite', marcheId: ids.marcheA },
    { id: ids.vendeuse, telephone: '+243810000005', nom: 'Mama Rose', marcheId: ids.marcheA, photoEtal: '/fichiers/etal.jpg' },
    { id: ids.autre, telephone: '+243810000006', nom: 'Mama Neema', marcheId: ids.marcheB },
  ]);
  await db.insert(produits).values([
    { id: ids.tomate, nom: 'Tomate' },
    { id: ids.tomates, nom: 'Tomates' },
    { id: ids.riz, nom: 'Riz' },
  ]);
  const maintenant = new Date();
  await db.insert(stocks).values([
    { vendeurId: ids.vendeuse, produitId: ids.tomate, etat: 'j_en_ai', misAJourLe: maintenant, photo: '/fichiers/tomate.jpg' },
    { vendeurId: ids.vendeuse, produitId: ids.tomates, etat: 'peu', misAJourLe: maintenant },
    { vendeurId: ids.autre, produitId: ids.tomates, etat: 'fini', misAJourLe: maintenant },
  ]);
  await db.insert(demandes).values([{ id: randomUUID(), vendeurId: ids.autre, produitId: ids.tomates }]);

  process.env.DATABASE_URL = URL_TEST;
  process.env.REDIS_URL = 'redis://localhost:6389/7'; // pas les files du serveur de développement
  const { AppModule } = await import('../src/app.module.js');
  const { configurerApp } = await import('../src/configurer-app.js');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication<NestExpressApplication>({ logger: false });
  configurerApp(app);
  await app.init();

  const tokens = app.get(TokenService);
  for (const qui of ['total', 'moderateur', 'lecteur', 'comite', 'vendeuse'] as const) {
    jetons[qui] = (await tokens.issue(ids[qui])).accessToken;
  }
}, 60_000);

afterAll(async () => {
  await app?.close();
  await db.$client.end();
  await surServeur(`drop database if exists ${NOM_BASE} with (force)`);
});

describe('accès selon le rôle', () => {
  it('refuse l’administration à une vendeuse', async () => {
    await http().get('/admin/moi').set(en('vendeuse')).expect(403);
  });

  it('dit à chacun ce qu’il peut faire', async () => {
    const { body } = await http().get('/admin/moi').set(en('moderateur')).expect(200);
    expect(body).toMatchObject({ role: 'admin', niveauAdmin: 'moderation', permissions: ['tableau', 'voir', 'moderer'] });
  });

  it('limite le comité au tableau de son marché', async () => {
    const { body } = await http().get('/admin/tableau').set(en('comite')).expect(200);
    expect(body.marcheId).toBe(ids.marcheA);
    await http().get(`/admin/tableau?marcheId=${ids.marcheB}`).set(en('comite')).expect(403);
    await http().get('/admin/vendeurs').set(en('comite')).expect(403);
    const marchesVus = await http().get('/admin/marches').set(en('comite')).expect(200);
    expect(marchesVus.body.elements.map((m: { id: string }) => m.id)).toEqual([ids.marcheA]);
  });

  it('donne à l’équipe le tableau de tous les marchés ensemble', async () => {
    const { body } = await http().get('/admin/tableau').set(en('lecteur')).expect(200);
    expect(body.marcheId).toBeNull();
    expect(body.indicateurs.demandes).toBe(1);
  });
});

describe('vendeurs', () => {
  it('pagine et filtre côté serveur', async () => {
    const { body } = await http().get('/admin/vendeurs?taille=2&page=2&tri=nom').set(en('lecteur')).expect(200);
    expect(body).toMatchObject({ total: 6, page: 2, taille: 2, pages: 3 });
    expect(body.elements).toHaveLength(2);
    const parMarche = await http().get(`/admin/vendeurs?marcheId=${ids.marcheB}`).set(en('lecteur')).expect(200);
    expect(parMarche.body.elements.map((v: { nom: string }) => v.nom)).toEqual(['Mama Neema']);
    await http().get('/admin/vendeurs?taille=500').set(en('lecteur')).expect(400);
  });

  it('montre la fiche d’une vendeuse', async () => {
    const { body } = await http().get(`/admin/vendeurs/${ids.vendeuse}`).set(en('lecteur')).expect(200);
    expect(body).toMatchObject({ nom: 'Mama Rose', marche: 'Mzee Kabila' });
    expect(body.stock).toHaveLength(2);
  });

  it('laisse la modération suspendre, note-le au journal, mais réserve les rôles', async () => {
    await http().patch(`/admin/vendeurs/${ids.autre}`).set(en('lecteur')).send({ suspendu: true }).expect(403);
    const { body } = await http().patch(`/admin/vendeurs/${ids.autre}`).set(en('moderateur')).send({ suspendu: true }).expect(200);
    expect(body.suspendu).toBe(true);
    await http().patch(`/admin/vendeurs/${ids.autre}`).set(en('moderateur')).send({ role: 'grossiste' }).expect(403);

    const entrees = await db.select().from(journalAdmin).where(eq(journalAdmin.cibleId, ids.autre));
    expect(entrees).toMatchObject([{ adminId: ids.moderateur, action: 'vendeur.suspendre' }]);
    await http().patch(`/admin/vendeurs/${ids.autre}`).set(en('moderateur')).send({ suspendu: false }).expect(200);
  });
});

describe('catalogue', () => {
  it('fusionne un doublon et garde un seul stock par vendeuse', async () => {
    const { body } = await http()
      .post(`/admin/produits/${ids.tomates}/fusionner`)
      .set(en('total'))
      .send({ versId: ids.tomate })
      .expect(200);
    expect(body).toMatchObject({ stocksDeplaces: 1, stocksEnDouble: 1, demandesDeplacees: 1 });
    const restants = await db.select().from(stocks).where(eq(stocks.produitId, ids.tomate));
    expect(restants).toHaveLength(2);
    expect(await db.select().from(produits).where(eq(produits.id, ids.tomates))).toHaveLength(0);
  });

  it('refuse de retirer un produit utilisé, accepte un produit vide', async () => {
    await http().delete(`/admin/produits/${ids.tomate}`).set(en('total')).expect(409);
    await http().delete(`/admin/produits/${ids.riz}`).set(en('moderateur')).expect(403);
    await http().delete(`/admin/produits/${ids.riz}`).set(en('total')).expect(204);
  });
});

describe('marchés, photos et journal', () => {
  it('ne retire pas un marché qui a des vendeurs', async () => {
    await http().delete(`/admin/marches/${ids.marcheA}`).set(en('total')).expect(409);
    const { body } = await http().patch(`/admin/marches/${ids.marcheB}`).set(en('total')).send({ zone: 'Gombe' }).expect(200);
    expect(body.zone).toBe('Gombe');
  });

  it('liste les photos et laisse la modération en retirer une', async () => {
    const { body } = await http().get('/admin/photos').set(en('lecteur')).expect(200);
    expect(body.total).toBe(2);
    const photoStock = body.elements.find((p: { type: string }) => p.type === 'stock');
    await http().delete(`/admin/photos/stock/${photoStock.id}`).set(en('lecteur')).expect(403);
    await http().delete(`/admin/photos/stock/${photoStock.id}`).set(en('moderateur')).expect(204);
    await http().delete(`/admin/photos/stock/${photoStock.id}`).set(en('moderateur')).expect(404);
    const apres = await http().get('/admin/photos?type=etal').set(en('lecteur')).expect(200);
    expect(apres.body.total).toBe(1);
  });

  it('montre le journal au niveau total seulement', async () => {
    await http().get('/admin/journal').set(en('moderateur')).expect(403);
    const { body } = await http().get('/admin/journal?action=produit.').set(en('total')).expect(200);
    expect(body.elements.map((e: { action: string }) => e.action).sort()).toEqual(['produit.fusionner', 'produit.supprimer']);
  });
});

describe('likelembas', () => {
  it('montre les tours, la part de chacune et les options du groupe', async () => {
    const id = randomUUID();
    await db.insert(likelembas).values({
      id,
      nom: 'Tontine des pagnes',
      createurId: ids.vendeuse,
      montant: 2000,
      frequence: 'semaine',
      debut: '2026-12-01',
      ordreTire: true,
      caisseSociale: 200,
      cycle: 2,
    });
    await db.insert(membresLikelemba).values([
      { likelembaId: id, vendeurId: ids.vendeuse, ordre: 1, demiParts: 4 },
      { likelembaId: id, vendeurId: ids.autre, ordre: 2 },
    ]);
    await db.insert(toursLikelemba).values([
      { likelembaId: id, tour: 1, vendeurId: ids.vendeuse },
      { likelembaId: id, tour: 2, vendeurId: ids.autre },
      { likelembaId: id, tour: 3, vendeurId: ids.vendeuse },
    ]);
    const { body } = await http().get(`/admin/likelembas/${id}`).set(en('lecteur')).expect(200);
    expect(body).toMatchObject({ ordreTire: true, caisseSociale: 200, amendeParJour: null, cycle: 2 });
    expect(body.membres).toEqual([
      expect.objectContaining({ vendeurId: ids.vendeuse, demiParts: 4, tours: [1, 3] }),
      expect.objectContaining({ vendeurId: ids.autre, demiParts: 2, tours: [2] }),
    ]);
  });
});

/** Attend qu'un travail en arrière-plan (BullMQ) ait fini : il tourne dans le même serveur de test. */
async function attendre<T>(lire: () => Promise<T>, fini: (valeur: T) => boolean): Promise<T> {
  for (let i = 0; i < 50; i++) {
    const valeur = await lire();
    if (fini(valeur)) return valeur;
    await new Promise((r) => setTimeout(r, 100));
  }
  return lire();
}

describe('signalements', () => {
  it('laisse une vendeuse signaler une photo ou un collègue, une seule fois', async () => {
    await db.update(vendeurs).set({ photoEtal: '/fichiers/neema.jpg' }).where(eq(vendeurs.id, ids.autre));
    const photo = { cible: 'photo', photoUrl: '/fichiers/neema.jpg', motif: 'photo_choquante' };
    await http().post('/signalements').set(en('vendeuse')).send(photo).expect(200);
    await http().post('/signalements').set(en('vendeuse')).send(photo).expect(200);
    await http().post('/signalements').set(en('vendeuse')).send({ ...photo, photoUrl: '/fichiers/inconnue.jpg' }).expect(404);
    await http()
      .post('/signalements')
      .set(en('vendeuse'))
      .send({ cible: 'vendeur', vendeurId: ids.autre, motif: 'malhonnete', commentaire: 'Prix faux' })
      .expect(200);
    await http().post('/signalements').set(en('vendeuse')).send({ cible: 'vendeur', vendeurId: ids.vendeuse, motif: 'autre' }).expect(400);
  });

  it('regroupe les signalements et laisse la modération retirer la photo', async () => {
    const { body } = await http().get('/admin/signalements').set(en('lecteur')).expect(200);
    expect(body.total).toBe(2);
    expect(body.elements.every((e: { nombre: number }) => e.nombre === 1)).toBe(true);
    const photo = { cible: 'photo', photoUrl: '/fichiers/neema.jpg', decision: 'retirer_photo' };
    await http().post('/admin/signalements/traiter').set(en('lecteur')).send(photo).expect(403);
    const traite = await http().post('/admin/signalements/traiter').set(en('moderateur')).send(photo).expect(200);
    expect(traite.body).toEqual({ signalements: 1, photosRetirees: 1 });
    const [neema] = await db.select().from(vendeurs).where(eq(vendeurs.id, ids.autre));
    expect(neema.photoEtal).toBeNull();
    await http().post('/admin/signalements/traiter').set(en('moderateur')).send(photo).expect(404);
    const ouverts = await http().get('/admin/signalements').set(en('lecteur')).expect(200);
    expect(ouverts.body.total).toBe(1);
  });
});

describe('annonces, avertissements et notes', () => {
  it('envoie une annonce aux vendeuses d’un marché, au niveau total seulement', async () => {
    await http().post('/admin/annonces').set(en('moderateur')).send({ message: 'Marché fermé lundi' }).expect(403);
    const { body } = await http()
      .post('/admin/annonces')
      .set(en('total'))
      .send({ message: 'Marché fermé lundi', marcheId: ids.marcheA })
      .expect(201);
    // Marché A : la vendeuse et le comité (les comptes inscrits, non suspendus).
    const recus = await attendre(
      () => db.select().from(notifications).where(eq(notifications.annonceId, body.id)),
      (lignes) => lignes.length >= 2,
    );
    expect(recus.map((n) => n.vendeurId).sort()).toEqual([ids.comite, ids.vendeuse].sort());
    const messages = await http().get('/notifications').set(en('vendeuse')).expect(200);
    expect(messages.body[0]).toMatchObject({ type: 'annonce', annonce: { genre: 'annonce', message: 'Marché fermé lundi' } });
  });

  it('avertit une vendeuse et le garde dans ses notes internes', async () => {
    await http().post(`/admin/vendeurs/${ids.autre}/avertissement`).set(en('lecteur')).send({ message: 'Respectez les prix' }).expect(403);
    await http().post(`/admin/vendeurs/${ids.autre}/avertissement`).set(en('moderateur')).send({ message: 'Respectez les prix' }).expect(201);
    await http().post(`/admin/vendeurs/${ids.autre}/notes`).set(en('moderateur')).send({ texte: 'Vue au marché, promet de changer' }).expect(201);
    const { body } = await http().get(`/admin/vendeurs/${ids.autre}/notes`).set(en('lecteur')).expect(200);
    expect(body.map((n: { texte: string }) => n.texte).sort()).toEqual(
      ['Avertissement envoyé : Respectez les prix', 'Vue au marché, promet de changer'].sort(),
    );
    expect(await db.select().from(notesAdmin).where(eq(notesAdmin.vendeurId, ids.autre))).toHaveLength(2);
  });
});

describe('suspension temporaire', () => {
  it('suspend pour une durée, puis rend l’accès à la date de fin', async () => {
    const { body } = await http()
      .patch(`/admin/vendeurs/${ids.vendeuse}`)
      .set(en('moderateur'))
      .send({ suspendu: true, suspenduJours: 7, motifSuspension: 'Photos choquantes' })
      .expect(200);
    expect(new Date(body.suspenduJusquA).getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 3600_000);
    await http().get('/notifications').set(en('vendeuse')).expect(401);

    await db.update(vendeurs).set({ suspenduJusquA: new Date(Date.now() - 1000) }).where(eq(vendeurs.id, ids.vendeuse));
    await http().get('/notifications').set(en('vendeuse')).expect(200);
    const [rose] = await db.select().from(vendeurs).where(eq(vendeurs.id, ids.vendeuse));
    expect(rose).toMatchObject({ suspendu: false, suspenduJusquA: null, motifSuspension: null });
  });
});

describe('suivi', () => {
  it('compare les marchés avec des chiffres agrégés', async () => {
    await http().get('/admin/comparaison').set(en('comite')).expect(403);
    const { body } = await http().get('/admin/comparaison?tri=vendeurs').set(en('lecteur')).expect(200);
    expect(body.total).toBe(2);
    expect(body.elements[0]).toMatchObject({ nom: 'Mzee Kabila', vendeurs: 2 });
    expect(body.elements[1]).toMatchObject({ nom: 'Marché Central', demandes: 1 });
  });

  it('liste les commandes groupées et laisse la modération en annuler une', async () => {
    const grossisteId = randomUUID();
    await db.insert(vendeurs).values({ id: grossisteId, telephone: '+243810000009', nom: 'Grossiste', role: 'grossiste', marcheId: ids.marcheA });
    const commandeId = randomUUID();
    await db.insert(commandesGroupees).values({
      id: commandeId,
      marcheId: ids.marcheA,
      createurId: ids.vendeuse,
      grossisteId,
      produitId: ids.tomate,
      dateLimite: new Date(Date.now() + 86_400_000),
    });
    const { body } = await http().get('/admin/commandes?statut=ouverte').set(en('lecteur')).expect(200);
    expect(body.elements).toMatchObject([{ id: commandeId, produit: 'Tomate', grossiste: 'Grossiste' }]);
    await http().post(`/admin/commandes/${commandeId}/annuler`).set(en('lecteur')).send({ motif: 'Grossiste inconnu' }).expect(403);
    await http().post(`/admin/commandes/${commandeId}/annuler`).set(en('moderateur')).send({ motif: 'Grossiste inconnu' }).expect(200);
    await http().post(`/admin/commandes/${commandeId}/annuler`).set(en('moderateur')).send({ motif: 'Grossiste inconnu' }).expect(409);
  });

  it('trouve les inscriptions à finir et les vendeuses inactives', async () => {
    await db.insert(vendeurs).values({ telephone: '+243810000010' });
    const incomplets = await http().get('/admin/vendeurs?etat=incomplet').set(en('lecteur')).expect(200);
    expect(incomplets.body.elements.map((v: { telephone: string }) => v.telephone)).toContain('+243810000010');
    expect(incomplets.body.elements.every((v: { nom: string | null; marcheId: string | null }) => !v.nom || !v.marcheId)).toBe(true);

    await db.update(vendeurs).set({ creeLe: new Date(Date.now() - 60 * 86_400_000) }).where(eq(vendeurs.id, ids.lecteur));
    const inactifs = await http().get('/admin/vendeurs?etat=inactif&joursInactif=30').set(en('lecteur')).expect(200);
    expect(inactifs.body.elements.map((v: { id: string }) => v.id)).toEqual([ids.lecteur]);
  });
});
