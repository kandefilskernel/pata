# Pata – code du MVP

Réseau d'entraide entre vendeurs des marchés traditionnels (RDC).

Codirecteur du projet : Nuru
Références : `Pata.pdf` (cahier des charges), `Pata-modifications.md`, `Pata-architecture.md`.

```
backend/   serveur NestJS + PostgreSQL + Redis (BullMQ)
mobile/    application Flutter (Android, et version web en complément)
docker-compose.yml   PostgreSQL et Redis pour le développement
```

## Démarrer en local

Prérequis : Node 22, Docker, Flutter 3.50 (et le SDK Android pour compiler l'APK).

```powershell
docker compose up -d
```

```powershell
cd backend
copy .env.example .env   # puis remplir JWT_SECRET (32 octets minimum, commande dans le fichier)
npx npm@11 install       # npm 10.9 plante sur ce projet (bug connu de npm), npm 11 non
npm run build
npx drizzle-kit migrate
npm run db:seed
node --env-file=.env dist/main.js
```

Le serveur écoute sur http://localhost:3100. En développement, les codes SMS s'affichent dans ses logs.
Les ports 5442 (PostgreSQL) et 6389 (Redis) évitent ceux déjà pris sur la machine.

```powershell
cd mobile
flutter run -d chrome
```

Sur un téléphone ou un émulateur Android : `flutter run --dart-define=API_URL=http://<adresse-du-serveur>:3100`.

Tests : `npm test` dans `backend/`, `flutter test` dans `mobile/`.

### Publier l'app Android

1. Une seule fois : créer la clé de signature et remplir `mobile/android/key.properties` d'après `key.properties.example`. Garder la clé et ses mots de passe en lieu sûr : sans eux, plus aucune mise à jour possible sur le Play Store.
2. Compiler avec l'adresse HTTPS du serveur (la compilation s'arrête si elle manque ou si elle est en HTTP) :

```powershell
flutter build appbundle --dart-define=API_URL=https://<serveur>
```

### Version MVP de l'app

Une même base de code, deux versions. Avec `--dart-define=MVP=true`, l'app ne garde que le réseau du marché (section 5.1) : Mon stock, Un client cherche, Mon réseau, Demandes du réseau, Messages et Profil. Le carnet (crédits, prêts), la likelemba, la caisse et les commandes groupées sont cachés, ainsi que leurs messages.

```powershell
flutter run -d chrome --dart-define=MVP=true
```

```powershell
flutter build apk --release --dart-define=API_URL=https://<serveur> --dart-define=MVP=true
```

Sur GitHub : Actions → « APK Android » → Run workflow, cocher « Version MVP ». L'APK arrive dans l'artifact `pata-mvp-apk`.

## Ce que fait le MVP (section 5.1)

| Fonction | État |
|---|---|
| Inscription par téléphone et code SMS | Fait (fournisseur SMS [À CHOISIR], codes dans les logs en dev) |
| Profil : nom, marché, catégorie, emplacement, photo de l'étal | Fait |
| Mon stock : J'en ai, Peu, Fini | Fait, hors-ligne avec synchronisation |
| Réseau activé / désactivé | Fait (seuls les vendeurs actifs voient et partagent) |
| Un client cherche… : texte ou voix | Fait |
| Contact en un clic : appel, WhatsApp | Fait |
| Prévenir tout le réseau (+ photo de l'article) | Fait : diffusion en arrière-plan, push ou SMS de secours |
| Rappel quotidien du stock | Fait côté serveur (6 h, heure de Lubumbashi) et bandeau dans l'app |
| Langues : français, kiswahili, lingála | Choix de langue fait ; **textes kiswahili et lingála à traduire** |
| Stock de plus d'une journée signalé « peu fiable » (9.4) | Fait |

## Étape 2 (section 5.2)

| Fonction | État |
|---|---|
| Réponses du réseau aux demandes (Oui / Non) | Fait : écran « Demandes du réseau », le vendeur qui cherche est prévenu d'un « Oui » (push ou SMS) |
| Notes entre vendeurs et badge « Vendeur fiable » | Fait : notes de 1 à 5 après un dépannage confirmé, badge selon des seuils réglables |
| Historique des dépannages donnés et reçus | Fait : écran « Mes dépannages » et compteurs de « Mon réseau » |
| Primes de recommandation | **Suivi seulement** : montant convenu, « prime reçue ». Le paiement mobile money attend l'opérateur [À CHOISIR] et l'avis juridique [À VÉRIFIER] |
| Alertes de pénurie | Fait : « Il vous reste peu : Huile, 3 vendeurs en ont » (push, une fois par jour et par produit) |
| Heures d'ouverture | Fait : un étal fermé n'est pas appelable (bouton « Fermé ») et ne reçoit pas les demandes |
| Accès USSD ou WhatsApp | **Pas commencé** : il faut d'abord choisir l'agrégateur USSD ou l'accès WhatsApp Business |

Choix faits là où le cahier des charges ne tranche pas (validés le 2 décembre 2026) :

- **Dépannage donné / reçu** : « donné » = j'ai envoyé mon client chez un collègue ; « reçu » = un collègue m'a envoyé le sien. C'est le sens de la section 6, où la prime et le point de confiance vont à celui qui recommande.
- **Badge « Vendeur fiable »** : moyenne d'au moins 4 sur 5 et au moins 5 notes. Réglable par `BADGE_NOTE_MIN` et `BADGE_NOTES_MIN`.
- **Montant de la prime** : saisi par le vendeur qui a reçu le client quand il confirme la vente (facultatif), en attendant le [TAUX À DÉFINIR].
- **Mauvaises notes répétées** : à partir de 3 notes de 1 ou 2, le serveur écrit une alerte « à examiner » dans ses logs, et le vendeur apparaît en rouge dans l'administration (filtre « Mauvaises notes répétées »).
- **Heures d'ouverture** : une plage « 07:00-18:00 » à l'heure de Lubumbashi.

## Étape 3 (section 5.3 et phase 3 « Croissance »)

| Fonction | État |
|---|---|
| Extension à d'autres marchés et villes | Fait : l'équipe crée les marchés et les villes dans la page d'administration |
| Administration (section 9.2, module 10) | Fait : app web séparée `admin/` (voir plus bas) |
| Tableaux de bord de la demande | Fait : indicateurs de la section 13, produits les plus demandés, ruptures, demandes par jour. Chiffres agrégés seulement. Le comité de marché ne voit que son marché |
| Commandes groupées auprès des grossistes | Fait : lancer, se joindre, envoi automatique à la date limite, prix du grossiste, livraison. Paiement hors de Pata |
| Livraison locale | Pas commencé (à décider : qui livre et comment) |
| Crédit fournisseur, micro-prêts, assurance | Pas commencé : réservé à des partenaires agréés, avis juridique [À VÉRIFIER] |

### Administration web (`admin/`)

Une app web à part (Vite + React), pour l'équipe Pata et les comités de marché. Elle appelle le serveur et ne
montre que ce que le compte a le droit de faire ; le serveur vérifie chaque droit de son côté.

| Rubrique | Ce qu'on y fait |
|---|---|
| Tableau de bord | Indicateurs agrégés par marché ou pour tous les marchés (le comité ne voit que le sien) |
| Comparer les marchés | Les marchés côte à côte sur 7, 30 ou 90 jours : vendeurs actifs, demandes et leur évolution, % satisfaites, % stocks à jour |
| Vendeurs | Recherche et filtres (marché, rôle, compte suspendu, mauvaises notes, « À aider » : inscription incomplète ou inactive depuis N jours), fiche (stock, demandes, notes, dernière activité), avertissement, suspension pour 1, 7, 30 jours ou jusqu'à nouvel ordre avec motif (levée d'elle-même), notes internes de l'équipe, rôle et niveau. Le carnet (crédits, caisse) reste privé |
| Signalements | Photos et vendeurs signalés depuis l'app, regroupés par cible : rejeter, retenir, ou retirer la photo partout |
| Annonces | Message à tous les vendeurs, à un marché ou à une ville : il arrive dans « Messages », lu à voix haute |
| Demandes, Photos | Toutes les demandes ; photos d'article et d'étal, retrait d'une photo choquante |
| Commandes groupées | Toutes les commandes auprès des grossistes ; annuler une commande abusive (participants et grossiste prévenus) |
| Likelembas | Groupes, membres, paiements et litiges, en lecture seule |
| Marchés, Catalogue, Catégories | Créer, modifier, retirer un marché vide ; corriger un produit, fusionner les doublons |
| Journal | Chaque changement fait dans l'administration : qui, quoi, quand |

Niveaux de l'équipe Pata (rôle « admin ») : **lecture** (tout voir), **modération** (en plus : avertir ou suspendre un vendeur,
retirer une photo, traiter un signalement, annuler une commande groupée), **total** (en plus : annonces, marchés, catalogue, catégories, rôles et niveaux, journal). Le comité de marché
ne voit que le tableau de bord de son marché. Toutes les listes sont paginées et filtrées par le serveur (100 lignes au plus).

```powershell
cd admin
npm install
npm run dev
```

Puis http://localhost:5180 (le serveur doit tourner sur le port 3100 ; connexion par code SMS). Pour héberger la page
ailleurs que le serveur : `VITE_API_URL=https://api…` au moment de `npm run build`, et ajouter l'adresse de la page à
`CORS_ORIGINS` du serveur.

Pour nommer le premier membre de l'équipe, au niveau « total » (il doit s'être connecté une fois) :

```powershell
cd backend
npm run nommer -- +243XXXXXXXXX admin
```

Ensuite, les rôles (grossiste, comité de marché, équipe et son niveau) se donnent depuis la fiche du vendeur.

## Ajouts hors du cahier des charges (4 décembre 2026)

| Fonction | État |
|---|---|
| Carnet de crédit client (« je te paie demain ») | Fait : client, montant, objet, jour promis, paiements en plusieurs fois, noté même sans réseau. Pata n'écrit jamais au client : le vendeur le relance par SMS ou WhatsApp depuis son téléphone, avec un message prérempli |
| Prêts de marchandise entre vendeurs | Fait : le prêteur note le prêt, l'emprunteur confirme « Oui, j'ai reçu », seul le prêteur note « Il m'a rendu » |
| Rappels d'échéance | Chaque matin à 7 h (`ECHEANCES_CRON`) : « 3 clients doivent vous payer aujourd'hui » (push), prêts à rendre (push, SMS de secours pour l'emprunteur), likelemba du jour (voir plus bas) |
| Likelemba (tontine) | Fait : nom, cotisation en FC ou en $, rythme (jour, semaine, mois), premier jour, règles du groupe et membres du marché dans l'ordre des tours. Pata calcule à qui c'est le tour et la somme reçue. L'organisatrice peut toujours cocher qui a cotisé, y compris les tours en retard. Le jour du tour, le bénéficiaire et ceux qui n'ont pas cotisé reçoivent un push. Pata ne touche jamais à l'argent |
| Paiements de likelemba (double validation) | Fait (5 décembre 2026). Modèle sans conservation de fonds : l'argent va directement au bénéficiaire du tour (ou à l'organisatrice). **Mobile Money** (M-Pesa, Airtel Money, Orange Money) : numéro, montant et devise copiables d'une touche ; envoi par le menu habituel ; déclaration en collant le SMS de l'opérateur (ID de transaction, montant et opérateur lus automatiquement) ou en tapant l'ID → « Déclaré » ; le receveur vérifie son propre SMS et confirme → « Validé », avec reçu horodaté. **Espèces** : le receveur choisit le cotisant et montre un QR code ou un code à 4 chiffres, calculé sur son téléphone même sans internet (HMAC, fenêtre de 10 min) ; le cotisant le scanne ou le tape → validé dès que le serveur constate la concordance. **Anti-fraude** : référence de transaction et empreinte SHA-256 du SMS uniques (une preuve ne sert qu'une fois), montant exact obligatoire, 5 codes faux par 24 h au plus. **Hors-ligne** : la déclaration est gardée chiffrée sur le téléphone (Keystore) avec l'heure réelle (`date_declaration_local`) et part au retour du réseau ; la dernière liste reste lisible sans réseau. **Confiance** : règles acceptées par chaque membre avant de payer, fiabilité de chacun (cotisations, retards, paiements refusés), litige (« Je n'ai pas reçu ») tranché par l'organisatrice, sauf pour son propre paiement ; le receveur peut toujours revenir sur sa contestation (« Finalement, j'ai reçu ») |
| Likelemba sans savoir lire | Fait (5 décembre 2026). Chaque écran se lit à voix haute (rond haut-parleur, `flutter_tts`, français lent) : où en est le tour, ce que je dois payer, à qui, le numéro chiffre par chiffre, le code espèces, le reçu. Payer se fait en étapes d'une seule action (Mobile Money bleu ou Espèces vert → envoyer → coller le SMS ou montrer le code), avec gros boutons icône + mot + couleur (vert = oui, rouge = non). Rien à écrire : « Je n'ai pas reçu », valider ou refuser un litige sont des questions oui / non dites à voix haute. Chaque personne a son initiale dans un rond de couleur |
| Cahier de caisse | Fait : ventes, achats de marchandise et dépenses du jour, « Ce que j'ai gagné aujourd'hui » et les 7 derniers jours. On peut dicter (« vendu 3 tas de tomates 1500 », « transport 1000 ») : la fiche se remplit, on vérifie, on enregistre. Noté même sans réseau |

Écrans « Mon carnet » (onglets Mes clients, Prêts, Likelemba) et « Ma caisse » depuis l'accueil. Textes en français seulement, comme le reste de l'app.

## Reste à faire avant le pilote

- **Push dans l'app** : créer le projet Firebase et ajouter `google-services.json` dans `mobile/android/app/`, puis `firebase_messaging`. Le serveur sait déjà envoyer (variable `FIREBASE_CREDENTIALS_FILE`).
- **Fournisseur SMS** présent en RDC [À CHOISIR] : brancher sa classe à la place de `ConsoleSmsProvider` (`backend/src/sms/`).
- **Traductions** kiswahili et lingála (`mobile/lib/i18n/textes.dart`), par des locuteurs du marché pilote.
- **Délai d'expiration d'une demande** [À DÉFINIR] : variable `DEMANDE_EXPIRATION_MINUTES`.
- **Marché pilote** [À CHOISIR] : le script de départ crée un marché provisoire.
- **Distance dans le marché** : la maquette affiche « à 20 m », mais le schéma n'a pas de coordonnées. Pour l'instant, l'app affiche l'allée.
- **Avant la production** : jetons de connexion renouvelables (aujourd'hui valables 30 jours), compteurs de limite de requêtes dans Redis, stockage des photos chez l'hébergeur, HTTPS.
- **Aide en vidéo** (section 7) : quand les vidéos seront tournées.
- Étape 2 (section 5.2) : réponses Oui / Non, notes, badge, historique, primes.
