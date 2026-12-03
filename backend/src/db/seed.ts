/**
 * Données de départ pour le développement : un marché pilote et le catalogue de la maquette.
 * Le vrai marché pilote de Lubumbashi est encore [À CHOISIR] (Pata.pdf, section 12).
 *
 * Lancer : npm run db:seed
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { marches, produits } from './schema.js';

const db = drizzle(process.env.DATABASE_URL ?? 'postgres://pata:pata@localhost:5442/pata');

const existants = await db.select().from(marches);
if (existants.length === 0) {
  await db.insert(marches).values({ nom: 'Marché pilote [À CHOISIR]', ville: 'Lubumbashi' });
}

await db
  .insert(produits)
  .values([
    { nom: 'Tomates', categorie: 'Légumes', unite: 'tas' },
    { nom: 'Oignons', categorie: 'Légumes', unite: 'tas' },
    { nom: 'Choux', categorie: 'Légumes', unite: 'pièce' },
    { nom: 'Huile de palme 5 L', categorie: 'Huile', unite: 'bidon' },
  ])
  .onConflictDoNothing();

console.log('Données de départ en place.');
await db.$client.end();
