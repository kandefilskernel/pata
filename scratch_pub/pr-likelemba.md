## Résumé

Cette branche regroupe l'accueil et la reconnexion pensés pour les vendeuses, plusieurs corrections de plantages, et surtout les **paiements de likelemba en double validation, sans conservation de fonds** : Pata ne détient jamais l'argent, il garde les preuves.

## Likelemba : paiements (d583d20)

- **Monnaie du groupe** : francs congolais (CDF) ou dollars (USD).
- **Mobile Money** (M-Pesa, Airtel Money, Orange Money) :
  1. numéro du bénéficiaire, montant exact et devise copiables d'une touche ;
  2. envoi par le canal habituel (USSD ou app de l'opérateur) ;
  3. déclaration en collant le SMS de l'opérateur (ID de transaction, montant et opérateur lus automatiquement, alerte si le montant ne correspond pas) ou en tapant l'ID → statut **Déclaré** ;
  4. le bénéficiaire vérifie son propre SMS et confirme → **Validé**, reçu horodaté.
- **Espèces** : le receveur choisit le cotisant et montre un QR code ou un code à 4 chiffres, calculé sur son téléphone même sans internet (HMAC, fenêtre de 10 min). Le cotisant le scanne ou le tape → validé dès que le serveur constate la concordance. Sans code, le receveur confirme à la main.
- **Anti-fraude** : `reference_transaction` et `sms_brut_hash` uniques (une preuve ne sert qu'une fois), montant exact obligatoire, au plus 5 codes faux par 24 h.
- **Hors ligne** : la déclaration est gardée chiffrée sur le téléphone (Keystore/Keychain) avec l'heure réelle (`date_declaration_local`) et part au retour du réseau. Le SMS ne quitte jamais le téléphone. La dernière liste reste lisible sans réseau.
- **Gouvernance** : règles du groupe acceptées par chaque membre avant de payer, fiabilité de chacun (cotisations, retards, paiements refusés), litige « Je n'ai pas reçu » tranché par l'organisatrice (jamais pour son propre paiement). Le receveur peut revenir sur sa contestation.

### Serveur
- Migration `20261205085451_likelemba_paiements` : enums `devise`, `operateur_mobile`, `mode_paiement`, `statut_paiement` ; table `paiements_likelemba` ; colonnes `devise`, `regles` sur `likelembas` ; colonnes `operateur`, `numero_mobile`, `regles_acceptees_le`, `cle_confirmation` sur `membres_likelemba`.
- Routes : `POST /likelembas/:id/paiements`, `POST /likelembas/paiements/:pid/confirmation`, `POST /likelembas/paiements/:pid/arbitrage`, `PUT /likelembas/:id/moi`.
- Notifications push à chaque étape (déclaré, validé, contesté, refusé).

### Appli
- Nouvel écran `paiement_likelemba.dart` : payer, recevoir des espèces (QR + code), scanner, reçu.
- Nouvelles dépendances : `crypto`, `qr_flutter`, `mobile_scanner` ; permission caméra Android.

## Autres commits de la branche
- Accueil et reconnexion pensés pour les vendeuses, notes hors-ligne gardées
- Corrections vues en lançant l'app sur un écran de téléphone
- « J'envoie le client » : l'appel ne faisait rien
- setState() planté par un Future dans 5 écrans
- Sélecteurs natifs (date) en français
- Le profil d'un compte complet n'est plus écrasé à la reconnexion
- Crash des validateurs du formulaire d'inscription

## Tests
- Serveur : `npm test` (38 tests), `tsc` et lint propres.
- Appli : `flutter test` (22 tests), `flutter analyze` propre.
- De bout en bout sur une base locale : 47 vérifications d'API réussies (règles, Mobile Money, doublons, espèces, litiges, fiabilité) ; testé dans l'app web : le code espèces affiché par l'app est accepté par le serveur.

## Pas encore testé
- Scan du QR avec la caméra (vrai téléphone).
- Coffre chiffré et envoi différé en coupant le réseau sur un téléphone.
- Vrais SMS des opérateurs (les formats utilisés dans les tests sont inventés).

## Déploiement
Appliquer la migration : `npm run db:migrate` dans `backend`.
