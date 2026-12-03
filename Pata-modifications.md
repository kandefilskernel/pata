# Pata – Modifications du cahier des charges

Ce fichier liste les changements validés par rapport à `Pata.pdf`. Le PDF d'origine n'est pas modifié.

---

## Modification 1 – Photo de l'article dans les demandes

*Décembre 2026*

**Pourquoi :** le vendeur qui reçoit une demande doit voir l'article recherché, pour être sûr qu'il s'agit bien du même produit avant de répondre Oui ou Non.

### Section 9.3 – Table `demandes`

Nouveau champ :

| Champ | Type | Description |
|---|---|---|
| photo_article | fichier | Photo de l'article recherché, facultative |

### Section 7 – Écrans

| Écran | Changement |
|---|---|
| Un client cherche… | Le vendeur peut prendre une photo de l'article quand il lance une demande |
| Demandes du réseau | Chaque demande reçue affiche la photo de l'article, à côté du nom du produit |
