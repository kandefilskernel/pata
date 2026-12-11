## Résumé

Remise du pot de tontine : à chaque tour, le bénéficiaire doit confirmer qu'il a bien reçu son pot, avec une preuve, et le groupe continue ensuite avec les autres. Pata ne détient toujours aucun fonds : il garde la preuve et l'accord des deux.

## Comment ça marche

1. Les cotisants paient l'organisatrice ou le bénéficiaire, comme avant.
2. Le serveur calcule le pot à remettre d'après les cotisations validées (jamais envoyé par le téléphone). Tour partagé : le pot se coupe en deux. Organisatrice bénéficiaire : elle garde son pot.
3. L'organisatrice déclare la remise : Mobile Money (opérateur et référence) ou espèces.
4. Le bénéficiaire confirme « J'ai reçu mon pot » : le tour est clos, visible de tout le groupe.
5. Tant que le pot d'un tour précédent n'est pas confirmé, **aucune cotisation n'est acceptée pour les tours suivants** (déclarations des membres et cotisations notées à la main par l'organisatrice). Les retards sur un tour passé restent acceptés.
6. Si le bénéficiaire conteste ou ne répond pas, **l'équipe Pata tranche** depuis la page « Pots de tontine » de l'administration : clore le pot, ou refuser la remise (l'organisatrice redéclare avec une autre preuve). Note obligatoire, écrite au journal, notification aux deux parties.
7. Une même référence de transaction ne sert qu'une fois (cotisations et remises), et pas deux fois après un refus.

## Serveur
- Migrations `remises_pot` et `remises_pot_equipe` : table `remises_pot`, enum `statut_remise`.
- Routes : `POST /likelembas/:id/remises`, `POST /likelembas/remises/:rid/confirmation`, `GET /admin/remises`, `POST /admin/remises/:id/trancher`.
- `remise-pot.ts` : calcul du pot, sans la base.

## Application
- Bloc « Pots » et écran « Remettre le pot » (`remise_pot.dart`), en français, kiswahili et lingála, avec lecture à voix haute.

## Administration
- Nouvelle page « Pots de tontine ». Inclut aussi les évolutions de l'administration déjà en cours dans cette branche (tableau, vendeurs, styles).

## Autres
- `a-faire/kyc-aml` : KYC et AML préparés mais non branchés, à reprendre après l'ouverture de Pata Leo aux utilisateurs.

## Tests
- Serveur : 81 tests unitaires, 45 de bout en bout (dont `remise-pot.e2e-spec.ts`). Flutter : 31 tests. TypeScript et `flutter analyze` sans erreur.
- Pas essayé à l'écran : l'application mobile et la page admin n'ont pas été parcourues dans un navigateur.

## À savoir
- La déclaration de remise demande du réseau (les cotisations marchent toujours hors ligne).
- Pas encore de moyen d'annuler un tour entier si l'organisatrice n'a jamais remis l'argent.
