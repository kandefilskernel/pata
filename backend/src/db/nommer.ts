/**
 * Donne un rôle à un compte existant (il doit s'être connecté une fois avec son numéro).
 * Sert à nommer le premier membre de l'équipe Pata ; ensuite, la page d'administration suffit.
 *
 * Lancer : npm run nommer -- +243812345678 admin
 * Niveau super (peut tout effacer) : npm run nommer -- +243812345678 admin super
 */
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { normaliserTelephone } from '../auth/telephone.js';
import { niveauAdmin, role, vendeurs } from './schema.js';

const [saisie, nouveauRole = 'admin', niveau = 'total'] = process.argv.slice(2);
const telephone = normaliserTelephone(saisie ?? '');
if (!telephone || !(role.enumValues as readonly string[]).includes(nouveauRole) || !(niveauAdmin.enumValues as readonly string[]).includes(niveau)) {
  console.error(`Usage : npm run nommer -- <téléphone> <${role.enumValues.join('|')}> [${niveauAdmin.enumValues.join('|')}]`);
  process.exit(1);
}

const db = drizzle(process.env.DATABASE_URL ?? 'postgres://pata:pata@localhost:5442/pata');
const [vendeur] = await db
  .update(vendeurs)
  .set({
    role: nouveauRole as (typeof role.enumValues)[number],
    // Le premier membre de l'équipe a tous les droits ; les suivants sont nommés depuis la page.
    niveauAdmin: nouveauRole === 'admin' ? (niveau as (typeof niveauAdmin.enumValues)[number]) : null,
  })
  .where(eq(vendeurs.telephone, telephone))
  .returning({ nom: vendeurs.nom, role: vendeurs.role });
console.log(vendeur ? `${vendeur.nom ?? telephone} est maintenant « ${vendeur.role} ».` : `Aucun compte pour ${telephone}.`);
await db.$client.end();
