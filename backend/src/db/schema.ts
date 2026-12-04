/**
 * Schéma de la base, d'après la section 9.3 de Pata.pdf (tables du MVP)
 * et Pata-modifications.md (photo de l'article).
 *
 * Les identifiants sont des UUID : l'application peut les créer hors-ligne
 * et les renvoyer sans risque de doublon à la synchronisation.
 * Étape 2 : reponses, recommandations, notes. Étape 3 : rôles, catégories,
 * commandes groupées auprès des grossistes (section 5.3).
 * Ajouts demandés le 4 décembre 2026, hors du cahier des charges : carnet de crédit client
 * et prêts de marchandise entre vendeurs. Pata ne détient aucun fonds : il note seulement.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const etatStock = pgEnum('etat_stock', ['j_en_ai', 'peu', 'fini']);
export const statutDemande = pgEnum('statut_demande', ['ouverte', 'satisfaite', 'expiree']);
export const typeNotification = pgEnum('type_notification', [
  'demande',
  'reponse',
  'rappel_stock',
  'alerte',
  'recommandation', // étape 2 : « un collègue vous a envoyé un client, confirmez-vous ? »
  'commande', // étape 3 : commandes groupées
  'pret', // prêt de marchandise : à accepter, accepté, rendu, échéance
  'credit', // des clients doivent payer aujourd'hui
]);
export const langue = pgEnum('langue', ['fr', 'sw', 'ln']);
/**
 * Utilisateurs cibles (section 4) : vendeur de marché, grossiste, chef ou comité de marché,
 * et l'équipe Pata (administration, section 9.2).
 */
export const role = pgEnum('role', ['vendeur', 'grossiste', 'comite', 'admin']);
export const statutCommande = pgEnum('statut_commande', ['ouverte', 'envoyee', 'livree', 'annulee']);
/** en_attente : l'emprunteur n'a pas encore dit « Oui, j'ai reçu ». */
export const statutPret = pgEnum('statut_pret', ['en_attente', 'en_cours', 'refuse', 'rendu']);

const creeLe = () => timestamp('cree_le', { withTimezone: true }).notNull().defaultNow();

export const marches = pgTable('marches', {
  id: uuid().primaryKey().defaultRandom(),
  nom: text().notNull(),
  ville: text().notNull(),
  zone: text(),
});

export const vendeurs = pgTable(
  'vendeurs',
  {
    id: uuid().primaryKey().defaultRandom(),
    telephone: text().notNull().unique(),
    // Remplis à la fin de l'inscription : vides juste après la vérification du code SMS.
    nom: text(),
    marcheId: uuid('marche_id').references(() => marches.id),
    categoriePrincipale: text('categorie_principale'),
    emplacement: text(),
    photoEtal: text('photo_etal'),
    langue: langue().notNull().default('fr'),
    reseauActif: boolean('reseau_actif').notNull().default(false),
    heuresOuverture: text('heures_ouverture'),
    // Jeton Firebase du téléphone, pour le push (architecture, section 2).
    jetonPush: text('jeton_push'),
    role: role().notNull().default('vendeur'),
    // Section 11 : suspension en cas de fraude. Un compte suspendu ne peut plus se connecter.
    suspendu: boolean().notNull().default(false),
    creeLe: creeLe(),
  },
  (t) => [index('vendeurs_marche_reseau_idx').on(t.marcheId, t.reseauActif)],
);

/** Catégories proposées à l'inscription, gérées par l'équipe (section 9.2, module 10). */
export const categories = pgTable(
  'categories',
  {
    id: uuid().primaryKey().defaultRandom(),
    nom: text().notNull(),
  },
  (t) => [uniqueIndex('categories_nom_unique').on(sql`lower(${t.nom})`)],
);

export const produits = pgTable(
  'produits',
  {
    id: uuid().primaryKey().defaultRandom(),
    nom: text().notNull(),
    categorie: text(),
    unite: text(),
  },
  (t) => [uniqueIndex('produits_nom_unique').on(sql`lower(${t.nom})`)],
);

export const stocks = pgTable(
  'stocks',
  {
    id: uuid().primaryKey().defaultRandom(),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    produitId: uuid('produit_id')
      .notNull()
      .references(() => produits.id),
    etat: etatStock().notNull(),
    prixIndicatif: integer('prix_indicatif'), // en francs congolais, facultatif
    misAJourLe: timestamp('mis_a_jour_le', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('stocks_vendeur_produit_unique').on(t.vendeurId, t.produitId),
    index('stocks_produit_etat_idx').on(t.produitId, t.etat),
  ],
);

export const demandes = pgTable(
  'demandes',
  {
    id: uuid().primaryKey(), // créé par le téléphone
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    produitId: uuid('produit_id')
      .notNull()
      .references(() => produits.id),
    diffuseeAuReseau: boolean('diffusee_au_reseau').notNull().default(false),
    statut: statutDemande().notNull().default('ouverte'),
    photoArticle: text('photo_article'), // Pata-modifications.md, modification 1
    creeLe: creeLe(),
  },
  (t) => [index('demandes_statut_cree_idx').on(t.statut, t.creeLe)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    type: typeNotification().notNull(),
    // Ce dont parle le message, pour l'afficher (produit, vendeur, photo…).
    demandeId: uuid('demande_id').references(() => demandes.id, { onDelete: 'cascade' }),
    reponseId: uuid('reponse_id').references(() => reponses.id, { onDelete: 'cascade' }),
    recommandationId: uuid('recommandation_id').references(() => recommandations.id, { onDelete: 'cascade' }),
    produitId: uuid('produit_id').references(() => produits.id), // alertes de pénurie
    commandeId: uuid('commande_id').references(() => commandesGroupees.id, { onDelete: 'cascade' }),
    pretId: uuid('pret_id').references(() => prets.id, { onDelete: 'cascade' }),
    lue: boolean().notNull().default(false),
    creeLe: creeLe(),
  },
  (t) => [
    index('notifications_vendeur_idx').on(t.vendeurId, t.creeLe),
    // Une seule notification par vendeur et par demande diffusée (réessais de la diffusion).
    uniqueIndex('notifications_vendeur_demande_unique')
      .on(t.vendeurId, t.demandeId)
      .where(sql`${t.type} = 'demande'`),
  ],
);

/** Réponses du réseau aux demandes (section 5.2) : « J'en ai » ou « Je n'en ai pas ». */
export const reponses = pgTable(
  'reponses',
  {
    id: uuid().primaryKey().defaultRandom(),
    demandeId: uuid('demande_id')
      .notNull()
      .references(() => demandes.id, { onDelete: 'cascade' }),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    disponible: boolean().notNull(),
    creeLe: creeLe(),
  },
  (t) => [uniqueIndex('reponses_demande_vendeur_unique').on(t.demandeId, t.vendeurId)],
);

/** Dépannages : un vendeur envoie son client chez un collègue (section 9.3). */
export const recommandations = pgTable(
  'recommandations',
  {
    id: uuid().primaryKey(), // créé par le téléphone
    demandeId: uuid('demande_id').references(() => demandes.id, { onDelete: 'set null' }),
    vendeurSourceId: uuid('vendeur_source_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    vendeurDestinationId: uuid('vendeur_destination_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    // null : en attente de la réponse du vendeur qui a reçu le client (section 9.4).
    confirmee: boolean(),
    prime: integer(), // en francs congolais [SI APPLICABLE], payée hors de Pata par mobile money
    primeRecue: boolean('prime_recue').notNull().default(false),
    creeLe: creeLe(),
  },
  (t) => [
    index('recommandations_source_idx').on(t.vendeurSourceId, t.creeLe),
    index('recommandations_destination_idx').on(t.vendeurDestinationId, t.creeLe),
  ],
);

/** Notes entre vendeurs après un dépannage confirmé (section 9.3). */
export const notes = pgTable(
  'notes',
  {
    id: uuid().primaryKey().defaultRandom(),
    recommandationId: uuid('recommandation_id')
      .notNull()
      .references(() => recommandations.id, { onDelete: 'cascade' }),
    auteurId: uuid('auteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    cibleId: uuid('cible_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    valeur: integer().notNull(),
    commentaire: text(),
    creeLe: creeLe(),
  },
  (t) => [
    uniqueIndex('notes_recommandation_auteur_unique').on(t.recommandationId, t.auteurId),
    index('notes_cible_idx').on(t.cibleId),
    check('notes_valeur_1_a_5', sql`${t.valeur} between 1 and 5`),
  ],
);

/**
 * Commandes groupées auprès des grossistes (section 5.3) : les vendeurs d'un marché regroupent
 * leurs achats d'un produit. Le paiement se fait directement avec le grossiste, hors de Pata.
 */
export const commandesGroupees = pgTable(
  'commandes_groupees',
  {
    id: uuid().primaryKey(), // créé par le téléphone
    marcheId: uuid('marche_id')
      .notNull()
      .references(() => marches.id),
    createurId: uuid('createur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    grossisteId: uuid('grossiste_id')
      .notNull()
      .references(() => vendeurs.id),
    produitId: uuid('produit_id')
      .notNull()
      .references(() => produits.id),
    dateLimite: timestamp('date_limite', { withTimezone: true }).notNull(),
    statut: statutCommande().notNull().default('ouverte'),
    prixUnitaire: integer('prix_unitaire'), // annoncé par le grossiste, en francs congolais
    creeLe: creeLe(),
  },
  (t) => [
    index('commandes_marche_statut_idx').on(t.marcheId, t.statut),
    index('commandes_grossiste_idx').on(t.grossisteId, t.statut),
    index('commandes_statut_limite_idx').on(t.statut, t.dateLimite),
  ],
);

/** Ce que chaque vendeur commande dans une commande groupée. */
export const participations = pgTable(
  'participations',
  {
    id: uuid().primaryKey().defaultRandom(),
    commandeId: uuid('commande_id')
      .notNull()
      .references(() => commandesGroupees.id, { onDelete: 'cascade' }),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    quantite: integer().notNull(),
    misAJourLe: timestamp('mis_a_jour_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('participations_commande_vendeur_unique').on(t.commandeId, t.vendeurId),
    check('participations_quantite_positive', sql`${t.quantite} > 0`),
  ],
);

/**
 * Carnet de crédit client : « je te paie demain ». Le vendeur note qui lui doit combien.
 * Le client n'utilise pas Pata : c'est le vendeur qui le relance, depuis son téléphone.
 */
export const credits = pgTable(
  'credits',
  {
    id: uuid().primaryKey(), // créé par le téléphone (noté même sans réseau)
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    clientNom: text('client_nom').notNull(),
    clientTelephone: text('client_telephone'),
    objet: text(), // « 2 sacs de riz »
    montant: integer().notNull(), // en francs congolais
    echeance: date({ mode: 'string' }), // jour de paiement promis, heure de Lubumbashi
    creeLe: creeLe(),
  },
  (t) => [
    index('credits_vendeur_idx').on(t.vendeurId, t.creeLe),
    index('credits_echeance_idx').on(t.echeance),
    check('credits_montant_positif', sql`${t.montant} > 0`),
  ],
);

/** Ce que le client a déjà payé, en une ou plusieurs fois. */
export const paiementsCredit = pgTable(
  'paiements_credit',
  {
    id: uuid().primaryKey(), // créé par le téléphone : un renvoi ne compte pas deux fois
    creditId: uuid('credit_id')
      .notNull()
      .references(() => credits.id, { onDelete: 'cascade' }),
    montant: integer().notNull(),
    creeLe: creeLe(),
  },
  (t) => [index('paiements_credit_idx').on(t.creditId), check('paiements_montant_positif', sql`${t.montant} > 0`)],
);

/** Prêt de marchandise entre vendeurs : « prête-moi 2 sacs, je te rends samedi ». */
export const prets = pgTable(
  'prets',
  {
    id: uuid().primaryKey(), // créé par le téléphone
    preteurId: uuid('preteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    emprunteurId: uuid('emprunteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    objet: text().notNull(), // « 2 sacs d'oignons »
    valeur: integer(), // en francs congolais, facultatif
    echeance: date({ mode: 'string' }), // jour de retour promis, heure de Lubumbashi
    statut: statutPret().notNull().default('en_attente'),
    renduLe: timestamp('rendu_le', { withTimezone: true }),
    creeLe: creeLe(),
  },
  (t) => [
    index('prets_preteur_idx').on(t.preteurId, t.creeLe),
    index('prets_emprunteur_idx').on(t.emprunteurId, t.creeLe),
    index('prets_statut_echeance_idx').on(t.statut, t.echeance),
  ],
);

/** Codes SMS de connexion en attente (table technique, hors du cahier des charges). */
export const codesSms = pgTable('codes_sms', {
  telephone: text().primaryKey(),
  codeHash: text('code_hash').notNull(),
  expireLe: timestamp('expire_le', { withTimezone: true }).notNull(),
  essais: integer().notNull().default(0),
  envois: integer().notNull().default(1),
  fenetreDebut: timestamp('fenetre_debut', { withTimezone: true }).notNull().defaultNow(),
});

export type Vendeur = typeof vendeurs.$inferSelect;
export type Produit = typeof produits.$inferSelect;
export type Stock = typeof stocks.$inferSelect;
export type Demande = typeof demandes.$inferSelect;
export type Recommandation = typeof recommandations.$inferSelect;
export type CommandeGroupee = typeof commandesGroupees.$inferSelect;
export type Credit = typeof credits.$inferSelect;
export type Pret = typeof prets.$inferSelect;
export type Role = (typeof role.enumValues)[number];
export type EtatStock = (typeof etatStock.enumValues)[number];
