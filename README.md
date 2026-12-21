# Kresus

Application de bureau de gestion simple des finances familiales, pour les usages français, inspirée de Microsoft Money. L’interface et la documentation sont en français ; le code est en anglais.

- [Site officiel, captures d’écran et téléchargement](https://kissifrot.github.io/kresus/)
- [Spécification et état fonctionnel](SPECIFICATION.md) : fonctionnalités réalisées, règles métier et besoins restant à traiter.
- [Guide de développement](kresus/README.md) : installation, tests, stockage et organisation du code.
- [Captures de référence](references/) pour l’interface.

Le code original de Kresus est distribué sous licence [GNU GPL version 3 uniquement](LICENSE).

## Code signing policy

Depuis la v0.1.7, les installateurs Windows (`.exe` et `.msi`) des versions stables sont signés avec un certificat Certum au nom du mainteneur. Les notes de chaque version indiquent le statut de la signature.

- Philippe Villiers ([kissifrot](https://github.com/kissifrot)) maintient Kresus, assure la revue du code et approuve les demandes de signature.
- Les installateurs stables sont produits à partir du dépôt public par GitHub Actions. Le workflow demande une approbation manuelle avant la signature et vérifie les signatures horodatées avant de créer le brouillon de release.
- Kresus conserve les données financières sur l’ordinateur. L’application ne transmet aucune information à un autre système réseau sauf à la demande explicite de la personne qui l’utilise ou l’installe.
