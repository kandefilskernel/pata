# Audit de sécurité défensif — Pata

_Revue du code au 4 décembre 2026. Backend NestJS + application Flutter._

## Verdict général

Le code est **solide et bien défendu**. Les points sensibles (authentification, rôles, argent) sont traités avec soin : codes SMS hachés, comparaison en temps constant, verrous en base, idempotence, cloisonnement par vendeur. Aucune faille critique trouvée. Les remarques ci-dessous sont surtout du **durcissement avant la production**, pas des trous béants.

---

## Ce qui est déjà bien fait

- **Codes SMS (OTP)** — hachés en HMAC-SHA256, jamais stockés en clair ; comparaison `timingSafeEqual` (pas de fuite par timing) ; usage unique garanti par la suppression atomique ; 5 essais max ; au plus 3 envois / 15 min via un seul ordre SQL (pas de course). `auth/codes.service.ts`
- **Authentification globale** — garde d'auth par défaut ; seuls `auth`, `health/ready`, `marches`, `categories` sont `@Public()` délibérément. Le vendeur est rechargé depuis la base à chaque requête → un **compte suspendu perd l'accès immédiatement**, même avec un jeton encore valable. `auth/jwt-auth.provider.ts`
- **Rôles (RBAC)** — `RolesGuard` propre ; le **comité de marché est cloisonné à son marché** (tableaux de bord, liste des marchés) ; un admin ne peut pas se suspendre ni se retirer son propre rôle. `admin/roles.ts`, `admin/admin.controller.ts`
- **Argent (carnet)** — chaque écriture est cadrée par `vendeurId = moi.id` ; paiements de crédit sous transaction `FOR UPDATE` avec refus de surpaiement ; prêts gérés par machine à états (`en_attente → en_cours/refuse → rendu`) avec le bon acteur à chaque étape ; likelemba réservée à l'organisatrice ; idempotence par UUID venant du téléphone partout. `carnet/*.controller.ts`
- **Upload de photos** — nom de fichier UUID **généré côté serveur** (pas de path traversal), vérification des *magic bytes* (le type annoncé par le client ne suffit pas), extensions en liste blanche, 2 Mo max. `fichiers/fichiers.service.ts`
- **Validation** — Zod sur tous les corps et paramètres (`StandardSchemaValidationPipe`), bornes de montant, UUID validés.
- **Config** — `JWT_SECRET` ≥ 32 octets exigé au démarrage ; `SMS_PROVIDER=console` interdit en production ; secrets hors du dépôt (`.env` ignoré, seul `.env.example` suivi).
- **Flutter** — jeton rangé dans `flutter_secure_storage` (Keychain/Keystore), pas dans `shared_preferences` ; cleartext HTTP seulement dans le manifest **debug**, pas en release ; aucun log de jeton/code/téléphone.

---

## Points à corriger / durcir (par ordre d'importance)

### 1. Jeton valable 30 jours, sans révocation fine — _moyen_ — ✅ CORRIGÉ (4 déc. 2026)
`app.module.ts` fixe `ttl: '30d'` sans *refresh token*. Un jeton volé restait utilisable 30 jours, et le seul moyen de le couper était de **suspendre le compte** (ce qui coupe aussi le vendeur légitime).

**Correction apportée** — révocation par version de jeton :
- Colonne `jeton_version` sur `vendeurs` (défaut 1). Migration `drizzle/20261204204541_revocation_jeton`.
- Chaque jeton émis porte le claim `ver` = version courante du compte (`auth.controller.ts`).
- `JwtAuth.validate()` (rechargé à chaque requête) refuse le jeton si `ver` ≠ version en base.
- Endpoint `POST /moi/deconnexion-globale` : incrémente la version → **tous les appareils** (celui-ci compris) sont déconnectés d'un coup, sans suspendre le compte. Idéal pour un téléphone perdu ou volé.
- Côté Flutter, un 401 déclenche déjà la déconnexion automatique : un appareil au jeton périmé se déconnecte seul à la requête suivante.
- Un jeton émis avant cette correction (sans `ver`) compte comme version 1 : personne n'est déconnecté au déploiement, et ces jetons tombent dès la première « déconnexion de tous les appareils ».
- Tests ciblés : `src/auth/jwt-auth.provider.spec.ts`.

**Reste conseillé avant la production** : raccourcir le `ttl` (p. ex. quelques jours) avec un vrai *refresh token*, pour que même sans « déconnexion globale » un jeton volé expire vite. La version de jeton ci-dessus fournit la révocation ; le TTL court réduit la fenêtre.

**Extension possible** : incrémenter aussi `jeton_version` lors d'une suspension, pour que, si le compte est un jour réactivé, les anciens jetons restent morts.

### 2. Le secret des codes SMS réutilise `JWT_SECRET` — _faible_
`codes.service.ts` hache les OTP avec `JWT_SECRET`. Séparer les usages de clés est une bonne pratique : si l'un fuit, l'autre tombe aussi.
→ Variable dédiée `OTP_SECRET` (≥ 32 octets).

### 3. Limites de requêtes en mémoire → par instance — _faible à moyen selon le déploiement_
`limite/limite.module.ts` garde les compteurs en RAM (déjà noté dans le code). Avec plusieurs serveurs, un attaquant réparti sur N instances multiplie par N le quota (dont le `verifier` OTP à 20/15 min). La limite OTP côté base atténue le risque SMS, mais pas le *brute-force* du code à 6 chiffres.
→ Passer le throttler sur un stockage Redis en production.

### 4. Pas d'en-têtes de sécurité (helmet) — _faible_
`configurer-app.ts` règle CORS mais pas d'en-têtes (CSP, X-Frame-Options, HSTS…). La page d'admin statique `/tableau/` et les photos sont servies par le même serveur.
→ Ajouter `helmet` (CSP stricte pour la page d'admin au minimum).

### 5. Page d'admin statique servie publiquement — _très faible_
`/tableau/` (HTML/JS) est servi sans auth. Les **données** derrière restent protégées (endpoints `@Roles('admin','comite')`), donc l'exposition se limite au code de la page.
→ Acceptable ; à garder en tête si la page contient un jour des informations sensibles.

---

## Non testé ici
- Déploiement réel (TLS/HSTS au niveau de l'hébergeur, secrets de prod).
- Dépendances (`npm audit` / `flutter pub outdated`) — à lancer dans la CI.
- Fournisseur SMS réel (le MVP est en mode `console`).

> Audit défensif, lecture de code seule. Aucune exploitation ni test d'intrusion n'a été mené.
