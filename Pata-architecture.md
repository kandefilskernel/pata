# Pata – Architecture technique

*Basée sur la section 9 de `Pata.pdf` et sur `Pata-modifications.md` · Décembre 2026*

Objectifs :
- **Scalable** : passer d'un marché pilote (20 à 30 vendeurs) à plusieurs villes de RDC sans tout réécrire.
- **Disponible** : le vendeur peut travailler même si le réseau ou le serveur tombe.
- **Communication entre vendeurs** : demandes, réponses Oui/Non, alertes au réseau, appel et WhatsApp en un clic.

---

## 1. Vue d'ensemble

```mermaid
flowchart TB
  subgraph Canaux["Canaux d'accès"]
    A["App Android légère<br/>base locale + file de synchro"]
    W["Version web simple"]
    U["USSD (étape 2)"]
    B["Robot WhatsApp (étape 2)"]
  end

  GW["Passerelle API<br/>HTTPS · équilibrage de charge · limite de débit"]

  subgraph API["Serveurs d'application (sans état, plusieurs copies)"]
    M1["Authentification<br/>téléphone + SMS"]
    M2["Profils et marchés"]
    M3["Catalogue produits"]
    M4["Stock"]
    M5["Recherche et proximité"]
    M6["Demandes et réponses"]
    M7["Notes et réputation"]
    M8["Primes mobile money<br/>(étape ultérieure)"]
    M10["Administration"]
  end

  Q[["File de messages<br/>événements"]]
  N["Module Notifications<br/>travailleurs en arrière-plan"]
  J["Tâches planifiées<br/>rappels, expiration, fraîcheur"]

  subgraph Donnees["Données"]
    DB[("Base principale<br/>relationnelle")]
    R[("Réplique en lecture")]
    C[("Cache<br/>stocks par marché")]
    S[("Stockage de fichiers<br/>photos étal et article")]
  end

  PUSH["Service de push"]
  SMS["Fournisseur SMS / USSD"]
  MM["Opérateurs mobile money"]

  A & W --> GW
  U & B --> GW
  GW --> API
  API --> DB
  API --> R
  API --> C
  API --> S
  API -- publie --> Q
  Q --> N
  J --> Q
  N --> PUSH --> A
  N --> SMS
  M8 -.-> MM
  DB -- réplication --> R
```

---

## 2. Comment les vendeurs communiquent

Le cahier des charges ne prévoit pas de messagerie interne. Les échanges passent par trois mécanismes.

| Besoin | Mécanisme | Section du document |
|---|---|---|
| Joindre un collègue | Appel ou WhatsApp en un clic. Le téléphone ouvre directement l'appli d'appel ou WhatsApp, sans passer par le serveur | 5.1 |
| Demander à tout le réseau | Demande diffusée aux vendeurs concernés, par push, avec un SMS de secours | 5.1, 9.1 |
| Répondre | Oui (« J'en ai ») ou Non, renvoyé au vendeur qui cherche | 5.2 |
| Rappels et alertes | Rappel quotidien du stock, alertes de pénurie | 5.1, 5.2 |

### Parcours « Prévenir tout le réseau »

```mermaid
sequenceDiagram
  participant V as Mama Rose (app)
  participant API as Serveur
  participant DB as Base
  participant Q as File de messages
  participant N as Notifications
  participant C as Collègues

  V->>API: Nouvelle demande (produit, photo facultative)
  API->>DB: Enregistre la demande (statut Ouverte)
  API->>Q: Événement « demande diffusée »
  API-->>V: Demande envoyée
  Q->>N: Traitement en arrière-plan
  N->>DB: Vendeurs du même marché, réseau activé, même catégorie
  N->>C: Push (ou SMS si pas de push)
  C->>API: Réponse Oui / Non
  API->>DB: Enregistre la réponse
  API->>Q: Événement « réponse reçue »
  Q->>N: Traitement
  N->>V: Push « Papa Jean en a »
```

La diffusion se fait **en arrière-plan**. L'envoi de la demande reste instantané pour le vendeur, qu'il y ait 30 ou 3 000 destinataires.

---

## 3. Scalabilité

1. **Serveurs sans état.** Aucune session n'est gardée en mémoire. On ajoute des copies derrière la passerelle quand la charge monte.
2. **Le marché comme unité de découpage.** Presque tout se passe à l'intérieur d'un marché : stock, recherche, demandes, vendeurs proches. Le champ `marche_id` est la clé naturelle :
   - toutes les tables principales l'indexent ;
   - le cache est organisé par marché ;
   - plus tard, on peut répartir les marchés ou les villes sur plusieurs bases sans changer l'application.
3. **Lectures séparées des écritures.** La recherche et les listes lisent la réplique ou le cache. La base principale ne reçoit que les écritures.
4. **Cache des stocks.** Une clé par couple marché et produit, qui contient la liste des vendeurs et leur état. La recherche « Un client cherche… » ne touche presque jamais la base.
5. **Travail lourd en arrière-plan.** Diffusion au réseau, SMS, rappels quotidiens et expiration des demandes passent par la file de messages et des travailleurs qu'on peut multiplier.
6. **Photos hors de la base.** `photo_etal` et `photo_article` vont dans un stockage de fichiers, compressées sur le téléphone avant l'envoi : le document demande une application peu gourmande en data.
7. **Commencer simple.** Au départ, un seul programme découpé en modules (les 10 modules de la section 9.2). On ne sépare en services distincts que les modules qui en ont besoin, par exemple les Notifications.

---

## 4. Disponibilité

| Risque | Réponse |
|---|---|
| Réseau instable chez le vendeur | **Mode hors-ligne** : l'app écrit d'abord dans sa base locale, puis synchronise quand le réseau revient (section 9.1) |
| Un serveur tombe | Plusieurs copies derrière la passerelle, vérification de santé, remplacement automatique |
| La base tombe | Base gérée avec bascule automatique vers une copie de secours, dans une autre zone du même fournisseur |
| Perte de données | Sauvegardes régulières et automatiques (section 9.1), restauration testée |
| Push non reçu | SMS de secours pour les demandes urgentes (section 9.1) |
| Pic d'activité, le jour du marché | Mise à l'échelle automatique des serveurs et des travailleurs |
| Vendeur sans smartphone | USSD et WhatsApp (étape 2), qui passent par la même API |

### Synchronisation hors-ligne

- Chaque changement est mis dans une **file d'envoi locale** : changement d'état du stock, demande, réponse.
- Chaque opération porte un **identifiant créé sur le téléphone**. Si elle est envoyée deux fois, elle n'est enregistrée qu'une fois.
- Pour le stock, c'est le **changement le plus récent qui gagne**, d'après `mis_a_jour_le`.
- Au retour du réseau, l'app envoie sa file, puis récupère tout ce qui a changé depuis sa dernière synchronisation.
- Un stock non mis à jour depuis plus d'une journée est marqué **peu fiable** (section 9.4).

---

## 5. Règles métier côté serveur (section 9.4)

| Règle | Où elle s'applique |
|---|---|
| Seuls les vendeurs avec le réseau activé voient et partagent les stocks | Filtre `reseau_actif` dans la recherche et la diffusion |
| Stock de plus d'une journée = peu fiable | Calculé à la lecture et par une tâche planifiée |
| Une demande expire après un délai court **[À DÉFINIR]** | Tâche planifiée : statut Ouverte → Expirée |
| Une prime ne compte que si le vendeur qui reçoit le client confirme | Champ `confirmee` dans `recommandations` |
| Mauvaises notes répétées = examen par l'équipe | Signalement dans le module Administration |

---

## 6. Sécurité (section 11)

- Connexion par **code SMS**, puis un jeton de session stocké sur le téléphone.
- Une personne, un compte, un étal : le numéro de téléphone est unique.
- HTTPS partout, limite du nombre de requêtes et de codes SMS par numéro.
- Seules les données nécessaires sont gardées : nom, téléphone, emplacement de l'étal.
- **Pata ne détient aucun fonds** : le module Primes ne fait que suivre les paiements, faits par les opérateurs mobile money.
- Respect de la réglementation congolaise sur les données et les paiements **[À VÉRIFIER]**.

---

## 7. Mise en place par phase (section 12)

| Phase | Architecture |
|---|---|
| Phase 1 – MVP | App Android hors-ligne, version web, un programme modulaire, base et réplique, cache, file de messages, push et SMS |
| Phase 2 – Consolidation | Réponses, notes, primes mobile money, accès USSD et WhatsApp sur la même API |
| Phase 3 – Croissance | Répartition des marchés ou des villes sur plusieurs bases, séparation des modules les plus chargés |

---

## 8. Choix techniques (validés le 1er décembre 2026)

Les fournisseurs marqués **[À CHOISIR]** restent à décider.

| Élément | Choix | Raison |
|---|---|---|
| App mobile et web | Flutter (même code pour Android et web) | Une seule équipe pour les deux, fonctionne sur des téléphones d'entrée de gamme |
| Base locale du téléphone | SQLite | Fonctionne hors-ligne, légère |
| Serveur | Node.js (NestJS) ou équivalent | Découpage en modules, beaucoup de développeurs disponibles |
| Base principale | PostgreSQL géré, avec réplique | Relationnelle, adaptée au schéma de la section 9.3, bascule automatique |
| Cache | Redis géré | Stocks par marché, compteurs, limite de débit |
| File de messages | Service de file géré par l'hébergeur | Diffusion au réseau et tâches en arrière-plan |
| Push | Firebase Cloud Messaging | Standard sur Android, gratuit |
| SMS / USSD / mobile money | Fournisseurs présents en RDC **[À CHOISIR]** | Dépend des opérateurs de la zone |
| Hébergement | Région cloud en Afrique **[À CHOISIR]** | Moins de délai pour les utilisateurs en RDC |
