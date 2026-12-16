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
 * Puis : suivi de la likelemba (tontine) et petit cahier de caisse.
 * 5 décembre 2026 : paiements de likelemba en double validation (Mobile Money ou espèces),
 * toujours sans conservation de fonds : Pata garde les preuves, jamais l'argent.
 */
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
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
  'likelemba', // ajouté à une likelemba, jour de cotisation, c'est votre tour
  'annonce', // message de l'équipe Pata ou avertissement (administration)
  'logement', // un vendeur cherche une maison à louer dans un quartier couvert par un commissionnaire
]);
export const langue = pgEnum('langue', ['fr', 'sw', 'ln']);
/**
 * Utilisateurs cibles (section 4) : vendeur de marché, grossiste, chef ou comité de marché,
 * et l'équipe Pata (administration, section 9.2).
 */
export const role = pgEnum('role', ['vendeur', 'grossiste', 'comite', 'admin']);
/**
 * Ce que fait la personne, choisi à l'inscription (« Je suis… ») ; le rôle, lui, dit ce qu'elle a le droit de faire.
 * vendeur : au marché ; commissionnaire : maisons à louer ; terrains : parcelles et maisons à vendre ;
 * transporteur : taxi-moto, pousse-pousse, porteur, camionnette ; artisan : couturier, cordonnier, réparateur…
 */
export const metier = pgEnum('metier', ['vendeur', 'commissionnaire', 'terrains', 'transporteur', 'artisan']);
/**
 * Niveau d'un membre de l'équipe Pata (rôle « admin ») dans la page d'administration :
 * lecture : tout voir ; moderation : en plus suspendre et retirer des photos ;
 * total : en plus gérer marchés, catalogue, catégories, rôles et lire le journal ;
 * super : en plus tout effacer. Réservé à Mchango, il se donne seulement en ligne de commande (npm run nommer).
 */
export const niveauAdmin = pgEnum('niveau_admin', ['lecture', 'moderation', 'total', 'super']);
/** annonce : à un marché ou à tous ; avertissement : à une vendeuse, avant une suspension. */
export const genreAnnonce = pgEnum('genre_annonce', ['annonce', 'avertissement']);
/** Signalement envoyé depuis l'application : une photo ou un vendeur. */
export const cibleSignalement = pgEnum('cible_signalement', ['photo', 'vendeur']);
export const motifSignalement = pgEnum('motif_signalement', ['photo_choquante', 'malhonnete', 'autre']);
/** ouvert : à traiter ; retenu : l'équipe a agi ; rejete : rien à reprocher. */
export const statutSignalement = pgEnum('statut_signalement', ['ouvert', 'retenu', 'rejete']);
export const statutCommande = pgEnum('statut_commande', ['ouverte', 'envoyee', 'livree', 'annulee']);
/** en_attente : l'emprunteur n'a pas encore dit « Oui, j'ai reçu ». */
export const statutPret = pgEnum('statut_pret', ['en_attente', 'en_cours', 'refuse', 'rendu']);
export const frequenceLikelemba = pgEnum('frequence_likelemba', ['jour', 'semaine', 'mois']);
/** Les deux monnaies de RDC : francs congolais et dollars. */
export const devise = pgEnum('devise', ['CDF', 'USD']);
export const operateurMobile = pgEnum('operateur_mobile', ['mpesa', 'airtel', 'orange']);
export const modePaiement = pgEnum('mode_paiement', ['mobile_money', 'especes']);
/**
 * declare : le cotisant dit avoir payé, le receveur doit confirmer ; valide : confirmé (reçu horodaté) ;
 * conteste : le receveur dit ne pas avoir reçu, l'organisatrice tranche ; rejete : preuve refusée.
 */
export const statutPaiement = pgEnum('statut_paiement', ['declare', 'valide', 'conteste', 'rejete']);
/** vente : argent qui entre ; achat : marchandise achetée ; depense : transport, taxe, repas… */
export const typeCaisse = pgEnum('type_caisse', ['vente', 'achat', 'depense']);
/** Échange de tours entre deux membres d'une likelemba : fait seulement si l'autre accepte. */
export const statutEchange = pgEnum('statut_echange', ['en_attente', 'accepte', 'refuse', 'annule']);
/** Ce que publie un commissionnaire (location) ou un vendeur de terrains (maison ou terrain à vendre). */
export const typeBien = pgEnum('type_bien', ['location', 'vente_maison', 'vente_terrain']);
/** disponible : visible du réseau ; loue, vendu : gardé dans « Mes annonces », plus montré aux autres. */
export const statutBien = pgEnum('statut_bien', ['disponible', 'loue', 'vendu']);
/** ouverte : les commissionnaires sont prévenus et répondent ; trouvee : la personne a trouvé, on n'en parle plus. */
export const statutDemandeLogement = pgEnum('statut_demande_logement', ['ouverte', 'trouvee']);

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
    metier: metier().notNull().default('vendeur'),
    // Sans marché (commissionnaire, transporteur, artisan…) : la ville où on le trouve. Un vendeur a celle de son marché.
    ville: text(),
    // Section 11 : suspension en cas de fraude. Un compte suspendu ne peut plus se connecter.
    suspendu: boolean().notNull().default(false),
    // Suspension temporaire : levée d'elle-même à cette date (null = jusqu'à nouvel ordre).
    suspenduJusquA: timestamp('suspendu_jusqu_a', { withTimezone: true }),
    motifSuspension: text('motif_suspension'),
    // Seulement pour le rôle « admin » : ce que ce membre de l'équipe peut faire (null = lecture).
    niveauAdmin: niveauAdmin('niveau_admin'),
    // Le code SMS certifie le numéro ; le PIN (haché) sert ensuite à se connecter. Voir auth/pin.service.ts.
    pinHash: text('pin_hash'),
    pinEssais: integer('pin_essais').notNull().default(0),
    pinBloqueJusqua: timestamp('pin_bloque_jusqua', { withTimezone: true }),
    creeLe: creeLe(),
  },
  (t) => [
    index('vendeurs_marche_reseau_idx').on(t.marcheId, t.reseauActif),
    index('vendeurs_role_idx').on(t.role),
    index('vendeurs_metier_ville_idx').on(t.metier, t.ville),
  ],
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
    photo: text('photo'), // photo de l'article chez ce vendeur, vue par les collègues qui le cherchent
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
  (t) => [
    index('demandes_statut_cree_idx').on(t.statut, t.creeLe),
    index('demandes_vendeur_cree_idx').on(t.vendeurId, t.creeLe),
  ],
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
    likelembaId: uuid('likelemba_id').references(() => likelembas.id, { onDelete: 'cascade' }),
    annonceId: uuid('annonce_id').references(() => annonces.id, { onDelete: 'cascade' }),
    demandeLogementId: uuid('demande_logement_id').references(() => demandesLogement.id, { onDelete: 'cascade' }),
    // Texte du message quand le type seul ne suffit pas (« Demain : 5 000 FC pour Mama Rose »).
    detail: text(),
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
  (t) => [
    uniqueIndex('reponses_demande_vendeur_unique').on(t.demandeId, t.vendeurId),
    index('reponses_vendeur_cree_idx').on(t.vendeurId, t.creeLe),
  ],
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

/**
 * Likelemba (tontine) : chacun cotise le même montant à chaque tour, et un membre reçoit tout,
 * chacun son tour dans l'ordre. L'argent passe de main en main : Pata suit seulement qui a cotisé.
 */
export const likelembas = pgTable(
  'likelembas',
  {
    id: uuid().primaryKey(), // créé par le téléphone
    nom: text().notNull(),
    createurId: uuid('createur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    montant: integer().notNull(), // cotisation de chaque membre à chaque tour, dans la devise du groupe
    devise: devise().notNull().default('CDF'),
    frequence: frequenceLikelemba().notNull(),
    debut: date({ mode: 'string' }).notNull(), // jour du premier tour, heure de Lubumbashi
    regles: text(), // règles du groupe, acceptées par chaque membre avant de payer
    // L'ordre des tours a été tiré au sort par le serveur (personne ne l'a choisi).
    ordreTire: boolean('ordre_tire').notNull().default(false),
    // Amende par jour de retard de cotisation, dans la devise du groupe (null : pas d'amende).
    amendeParJour: integer('amende_par_jour'),
    // Caisse sociale : montant en plus à chaque tour, gardé par l'organisatrice pour aider un membre
    // (deuil, maladie). Pata ne touche jamais l'argent : il tient seulement le compte (null : pas de caisse).
    caisseSociale: integer('caisse_sociale'),
    // Nouveau cycle : la likelemba d'avant (mêmes membres, même montant) et le numéro du cycle.
    precedenteId: uuid('precedente_id').references((): AnyPgColumn => likelembas.id, { onDelete: 'set null' }),
    cycle: integer().notNull().default(1),
    creeLe: creeLe(),
  },
  (t) => [
    index('likelembas_createur_idx').on(t.createurId),
    check('likelembas_montant_positif', sql`${t.montant} > 0`),
    check('likelembas_amende_positive', sql`${t.amendeParJour} is null or ${t.amendeParJour} > 0`),
    check('likelembas_caisse_positive', sql`${t.caisseSociale} is null or ${t.caisseSociale} > 0`),
  ],
);

/**
 * Les membres, et leur premier tour (1 = premier tour). Qui reçoit à chaque tour est dans [toursLikelemba] :
 * avec « deux parts » un membre a deux tours, avec une demi-part deux membres partagent un tour.
 */
export const membresLikelemba = pgTable(
  'membres_likelemba',
  {
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    ordre: integer().notNull(), // son premier tour (pour trier) ; tous ses tours : toursLikelemba
    // Sa part en demi-parts : 1 = demi-part (cotise la moitié, partage un tour), 2 = une part,
    // 4 = deux parts (cotise le double, reçoit à deux tours).
    demiParts: integer('demi_parts').notNull().default(2),
    // Où ce membre reçoit l'argent quand c'est son tour (par défaut : son téléphone).
    operateur: operateurMobile(),
    numeroMobile: text('numero_mobile'),
    // Son but personnel dans cette tontine (loyer, rentrée, deuil, dot…) : il n'est visible que de lui.
    objectif: text(),
    reglesAccepteesLe: timestamp('regles_acceptees_le', { withTimezone: true }),
    // Secret de ce membre pour calculer, même sans réseau, le code des remises en espèces.
    cleConfirmation: text('cle_confirmation')
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
  },
  (t) => [
    uniqueIndex('membres_likelemba_unique').on(t.likelembaId, t.vendeurId),
    index('membres_likelemba_vendeur_idx').on(t.vendeurId),
    check('membres_likelemba_parts', sql`${t.demiParts} in (1, 2, 4)`),
    check(
      'membres_likelemba_objectif',
      sql`${t.objectif} is null or ${t.objectif} in ('loyer', 'ecole', 'parcelle', 'commerce', 'moto', 'deuil', 'dot', 'soins', 'autre')`,
    ),
  ],
);

/** Les buts qu'un membre peut se fixer (une icône chacun dans l'app). */
export const OBJECTIFS_LIKELEMBA = ['loyer', 'ecole', 'parcelle', 'commerce', 'moto', 'deuil', 'dot', 'soins', 'autre'] as const;

/** Qui reçoit à chaque tour : un membre, ou deux membres à demi-part qui partagent la cagnotte. */
export const toursLikelemba = pgTable(
  'tours_likelemba',
  {
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    tour: integer().notNull(),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('tours_likelemba_unique').on(t.likelembaId, t.tour, t.vendeurId),
    index('tours_likelemba_vendeur_idx').on(t.vendeurId),
  ],
);

/** « Mama Rose a cotisé pour le tour 3 », noté par l'organisatrice. */
export const cotisations = pgTable(
  'cotisations',
  {
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    tour: integer().notNull(),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    creeLe: creeLe(),
  },
  (t) => [uniqueIndex('cotisations_unique').on(t.likelembaId, t.tour, t.vendeurId)],
);

/**
 * Paiement de cotisation en double validation : le cotisant déclare (preuve Mobile Money ou code de
 * remise en espèces), le receveur confirme. Une fois validé, la cotisation est notée.
 */
export const paiementsLikelemba = pgTable(
  'paiements_likelemba',
  {
    id: uuid().primaryKey(), // créé par le téléphone (déclaré même sans réseau)
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    tour: integer().notNull(),
    payeurId: uuid('payeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    // Le bénéficiaire du tour, ou l'organisatrice qui sert de trésorière.
    receveurId: uuid('receveur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    montant: integer().notNull(),
    devise: devise().notNull(),
    mode: modePaiement().notNull(),
    operateur: operateurMobile(),
    referenceTransaction: text('reference_transaction'), // ID de transaction de l'opérateur
    smsBrutHash: text('sms_brut_hash'), // empreinte SHA-256 du SMS collé (le SMS reste sur le téléphone)
    statut: statutPaiement().notNull().default('declare'),
    codeEchoue: boolean('code_echoue').notNull().default(false), // code espèces faux : à confirmer à la main
    dateDeclarationLocal: timestamp('date_declaration_local', { withTimezone: true }).notNull(), // heure du téléphone
    valideLe: timestamp('valide_le', { withTimezone: true }),
    motifLitige: text('motif_litige'),
    creeLe: creeLe(),
  },
  (t) => [
    uniqueIndex('paiements_likelemba_reference_unique').on(t.referenceTransaction),
    uniqueIndex('paiements_likelemba_sms_unique').on(t.smsBrutHash),
    index('paiements_likelemba_tour_idx').on(t.likelembaId, t.tour),
    index('paiements_likelemba_payeur_idx').on(t.payeurId, t.creeLe),
    check('paiements_likelemba_montant_positif', sql`${t.montant} > 0`),
  ],
);

/**
 * declaree : l'organisatrice dit avoir remis le pot ; recue : le bénéficiaire confirme (preuve complète,
 * le tour est clos) ; contestee : le bénéficiaire dit ne pas l'avoir reçu.
 */
export const statutRemise = pgEnum('statut_remise', ['declaree', 'recue', 'contestee']);

/**
 * Remise du pot : à chaque tour, ce que l'organisatrice a collecté est remis au bénéficiaire, avec une preuve
 * (référence Mobile Money, ou espèces) et la confirmation du bénéficiaire. Sans cette confirmation le tour
 * n'est pas clos. Une ligne par bénéficiaire et par tour (deux à un tour partagé). Pata ne touche jamais l'argent.
 */
export const remisesPot = pgTable(
  'remises_pot',
  {
    id: uuid().primaryKey().defaultRandom(),
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    tour: integer().notNull(),
    beneficiaireId: uuid('beneficiaire_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    remetteurId: uuid('remetteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    // Calculé par le serveur d'après les cotisations validées : jamais envoyé par le téléphone.
    montant: integer().notNull(),
    devise: devise().notNull(),
    mode: modePaiement().notNull(),
    operateur: operateurMobile(),
    referenceTransaction: text('reference_transaction'),
    statut: statutRemise().notNull().default('declaree'),
    motifLitige: text('motif_litige'),
    recueLe: timestamp('recue_le', { withTimezone: true }),
    // Rempli si l'équipe Pata a tranché à la place du bénéficiaire (qui ne répondait pas, ou en désaccord).
    trancheParId: uuid('tranche_par_id').references(() => vendeurs.id, { onDelete: 'set null' }),
    trancheLe: timestamp('tranche_le', { withTimezone: true }),
    creeLe: creeLe(),
  },
  (t) => [
    uniqueIndex('remises_pot_tour_unique').on(t.likelembaId, t.tour, t.beneficiaireId),
    uniqueIndex('remises_pot_reference_unique').on(t.referenceTransaction),
    index('remises_pot_beneficiaire_idx').on(t.beneficiaireId),
    check('remises_pot_montant_positif', sql`${t.montant} > 0`),
  ],
);

/** « Mama Rose demande à Mama Neema d'échanger leurs tours » : fait seulement si Mama Neema accepte. */
export const echangesTour = pgTable(
  'echanges_tour',
  {
    id: uuid().primaryKey().defaultRandom(),
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    demandeurId: uuid('demandeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    autreId: uuid('autre_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    motif: text(), // « maladie », « rentrée scolaire »… : dit au groupe pourquoi
    // Les deux tours échangés (avec deux parts, un membre a deux tours : on dit lequel).
    tourDemandeur: integer('tour_demandeur'),
    tourAutre: integer('tour_autre'),
    statut: statutEchange().notNull().default('en_attente'),
    creeLe: creeLe(),
    reponduLe: timestamp('repondu_le', { withTimezone: true }),
  },
  (t) => [index('echanges_tour_likelemba_idx').on(t.likelembaId, t.creeLe)],
);

/** Argent sorti de la caisse sociale pour aider un membre : noté par l'organisatrice, vu de tous. */
export const sortiesCaisseSociale = pgTable(
  'sorties_caisse_sociale',
  {
    id: uuid().primaryKey().defaultRandom(),
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    beneficiaireId: uuid('beneficiaire_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    montant: integer().notNull(),
    motif: text().notNull(),
    creeLe: creeLe(),
  },
  (t) => [
    index('sorties_caisse_sociale_likelemba_idx').on(t.likelembaId),
    check('sorties_caisse_sociale_montant_positif', sql`${t.montant} > 0`),
  ],
);

/** Une maman quitte le groupe avant son tour, une remplaçante reprend sa place : gardé pour l'historique. */
export const remplacementsLikelemba = pgTable(
  'remplacements_likelemba',
  {
    id: uuid().primaryKey().defaultRandom(),
    likelembaId: uuid('likelemba_id')
      .notNull()
      .references(() => likelembas.id, { onDelete: 'cascade' }),
    sortantId: uuid('sortant_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    remplacanteId: uuid('remplacante_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    ordre: integer().notNull(),
    creeLe: creeLe(),
  },
  (t) => [index('remplacements_likelemba_likelemba_idx').on(t.likelembaId)],
);

/** Petit cahier de caisse : ventes, achats et dépenses du jour, pour savoir ce qu'on a gagné. */
export const operationsCaisse = pgTable(
  'operations_caisse',
  {
    id: uuid().primaryKey(), // créé par le téléphone (noté même sans réseau)
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    type: typeCaisse().notNull(),
    montant: integer().notNull(), // en francs congolais
    libelle: text(), // « 3 tas de tomates »
    jour: date({ mode: 'string' }).notNull(), // jour du marché, heure de Lubumbashi
    creeLe: creeLe(),
  },
  (t) => [
    index('operations_caisse_vendeur_jour_idx').on(t.vendeurId, t.jour),
    check('operations_caisse_montant_positif', sql`${t.montant} > 0`),
  ],
);

/**
 * Journal de l'administration : chaque changement fait depuis la page d'administration
 * (qui, quoi, sur quoi, quand). On n'y efface rien.
 */
/**
 * Maisons à louer, maisons et terrains à vendre, publiés dans le réseau Pata (étape 2 des métiers).
 * Visibles de tous les comptes de la même ville tant qu'ils sont « disponibles ».
 */
export const biens = pgTable(
  'biens',
  {
    id: uuid().primaryKey().defaultRandom(),
    auteurId: uuid('auteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    type: typeBien().notNull(),
    // Celle de l'auteur au moment de publier : la recherche se fait dans sa ville.
    ville: text().notNull(),
    quartier: text().notNull(), // texte libre : la recherche ignore les majuscules
    prix: integer().notNull(), // loyer par mois pour une location, prix de vente sinon
    devise: devise().notNull().default('USD'),
    chambres: integer(), // maisons seulement
    garantieMois: integer('garantie_mois'), // location : mois de loyer d'avance demandés
    commission: text(), // facultatif, affiché s'il est rempli : « 1 mois de loyer », « 50 $ »…
    description: text(),
    photo: text(),
    statut: statutBien().notNull().default('disponible'),
    creeLe: creeLe(),
    misAJourLe: timestamp('mis_a_jour_le', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('biens_ville_statut_type_idx').on(t.ville, t.statut, t.type),
    index('biens_auteur_idx').on(t.auteurId, t.creeLe),
  ],
);

/** « Je cherche 2 chambres à Matete, 100 $ max » : prévient les commissionnaires qui couvrent ce quartier. */
export const demandesLogement = pgTable(
  'demandes_logement',
  {
    id: uuid().primaryKey().defaultRandom(),
    auteurId: uuid('auteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    ville: text().notNull(),
    quartier: text().notNull(),
    budgetMax: integer('budget_max').notNull(), // loyer par mois
    devise: devise().notNull().default('USD'),
    chambres: integer(), // nombre de chambres souhaité
    note: text(),
    statut: statutDemandeLogement().notNull().default('ouverte'),
    creeLe: creeLe(),
  },
  (t) => [
    index('demandes_logement_ville_statut_idx').on(t.ville, t.statut, t.creeLe),
    index('demandes_logement_auteur_idx').on(t.auteurId, t.creeLe),
  ],
);

/** Un commissionnaire répond à une demande : il montre une de ses maisons, ou dit seulement qu'il peut aider. */
export const reponsesLogement = pgTable(
  'reponses_logement',
  {
    id: uuid().primaryKey().defaultRandom(),
    demandeId: uuid('demande_id')
      .notNull()
      .references(() => demandesLogement.id, { onDelete: 'cascade' }),
    commissionnaireId: uuid('commissionnaire_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    bienId: uuid('bien_id').references(() => biens.id, { onDelete: 'set null' }),
    creeLe: creeLe(),
  },
  (t) => [uniqueIndex('reponses_logement_unique').on(t.demandeId, t.commissionnaireId)],
);

export const journalAdmin = pgTable(
  'journal_admin',
  {
    id: uuid().primaryKey().defaultRandom(),
    adminId: uuid('admin_id').references(() => vendeurs.id, { onDelete: 'set null' }),
    action: text().notNull(), // « vendeur.suspendre », « produit.fusionner »…
    cibleType: text('cible_type').notNull(),
    cibleId: text('cible_id'),
    details: jsonb().$type<Record<string, unknown>>(),
    creeLe: creeLe(),
  },
  (t) => [
    index('journal_admin_cree_idx').on(t.creeLe),
    index('journal_admin_admin_idx').on(t.adminId, t.creeLe),
    index('journal_admin_cible_idx').on(t.cibleType, t.cibleId),
  ],
);

/** Messages de l'équipe Pata aux vendeuses : à un marché, à tous, ou avertissement à une seule. */
export const annonces = pgTable(
  'annonces',
  {
    id: uuid().primaryKey().defaultRandom(),
    adminId: uuid('admin_id').references(() => vendeurs.id, { onDelete: 'set null' }),
    genre: genreAnnonce().notNull().default('annonce'),
    marcheId: uuid('marche_id').references(() => marches.id, { onDelete: 'set null' }), // null : tous les marchés
    vendeurId: uuid('vendeur_id').references(() => vendeurs.id, { onDelete: 'cascade' }), // avertissement
    message: text().notNull(),
    destinataires: integer(), // compté à l'envoi
    creeLe: creeLe(),
  },
  (t) => [index('annonces_cree_idx').on(t.creeLe), index('annonces_vendeur_idx').on(t.vendeurId)],
);

/** Notes internes de l'équipe sur un vendeur : jamais montrées au vendeur. */
export const notesAdmin = pgTable(
  'notes_admin',
  {
    id: uuid().primaryKey().defaultRandom(),
    vendeurId: uuid('vendeur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    adminId: uuid('admin_id').references(() => vendeurs.id, { onDelete: 'set null' }),
    texte: text().notNull(),
    creeLe: creeLe(),
  },
  (t) => [index('notes_admin_vendeur_idx').on(t.vendeurId, t.creeLe)],
);

/**
 * « Signaler » dans l'application : une photo (par son adresse : elle peut servir à un stock, une demande
 * ou un étal) ou un vendeur. Une personne ne signale qu'une fois la même chose.
 */
export const signalements = pgTable(
  'signalements',
  {
    id: uuid().primaryKey().defaultRandom(),
    auteurId: uuid('auteur_id')
      .notNull()
      .references(() => vendeurs.id, { onDelete: 'cascade' }),
    cible: cibleSignalement().notNull(),
    photoUrl: text('photo_url'),
    // Le vendeur signalé, ou celui à qui appartient la photo.
    vendeurId: uuid('vendeur_id').references(() => vendeurs.id, { onDelete: 'cascade' }),
    motif: motifSignalement().notNull(),
    commentaire: text(),
    statut: statutSignalement().notNull().default('ouvert'),
    traitePar: uuid('traite_par').references(() => vendeurs.id, { onDelete: 'set null' }),
    traiteLe: timestamp('traite_le', { withTimezone: true }),
    decision: text(),
    creeLe: creeLe(),
  },
  (t) => [
    uniqueIndex('signalements_auteur_cible_unique').on(t.auteurId, t.cible, sql`coalesce(${t.photoUrl}, ${t.vendeurId}::text)`),
    index('signalements_statut_cree_idx').on(t.statut, t.creeLe),
    index('signalements_vendeur_idx').on(t.vendeurId),
    check(
      'signalements_cible_renseignee',
      sql`(${t.cible} = 'photo' and ${t.photoUrl} is not null) or (${t.cible} = 'vendeur' and ${t.vendeurId} is not null)`,
    ),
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
export type Likelemba = typeof likelembas.$inferSelect;
export type PaiementLikelemba = typeof paiementsLikelemba.$inferSelect;
export type Devise = (typeof devise.enumValues)[number];
export type FrequenceLikelemba = (typeof frequenceLikelemba.enumValues)[number];
export type Role = (typeof role.enumValues)[number];
export type Metier = (typeof metier.enumValues)[number];
export type Bien = typeof biens.$inferSelect;
export type DemandeLogement = typeof demandesLogement.$inferSelect;
export type TypeBien = (typeof typeBien.enumValues)[number];
export type Signalement = typeof signalements.$inferSelect;
export type NiveauAdmin = (typeof niveauAdmin.enumValues)[number];
export type EtatStock = (typeof etatStock.enumValues)[number];
export type EchangeTour = typeof echangesTour.$inferSelect;
