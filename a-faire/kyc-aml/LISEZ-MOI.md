# KYC et AML : mis de côté

Décision : on laisse d'abord les utilisateurs accéder à Pata Leo, le KYC et l'AML viennent après.

Ce qui est prêt (pas branché, pas de migration) :
- `schema.patch` : tables `verifications_kyc` et `alertes_aml` (à appliquer avec `git apply`).
- `paliers.ts.txt` : paliers 0 à 2 et plafonds [À VÉRIFIER avec un juriste].
- `regles-aml.ts.txt` : 5 règles de surveillance des cotisations, seuils [À VÉRIFIER].
- `admin-conformite.controller.ts.txt` : routes admin (demander, vérifier, refuser, alertes, analyser).

Reste à faire : tests, module, pages admin, plafonds dans les tontines, parcours côté application.
Les photos de pièces ne doivent jamais aller dans /fichiers/ (public).
