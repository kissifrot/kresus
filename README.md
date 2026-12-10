# Kresus

Application de bureau de gestion simple des finances familiales, pour les usages français, inspirée de Microsoft Money. L’interface et la documentation sont en français ; le code est en anglais.

- [Spécification et état fonctionnel](SPECIFICATION.md) : fonctionnalités réalisées, règles métier et besoins restant à traiter.
- [Guide de développement](kresus/README.md) : installation, tests, stockage et organisation du code.
- [Captures de référence](references/) pour l’interface.

Le code original de Kresus est distribué sous licence [GNU GPL version 3 uniquement](LICENSE).

## Code signing policy

La signature Windows via SignPath Foundation est en préparation. Après acceptation du projet, les versions stables signées porteront la mention « Free code signing provided by SignPath.io, certificate by SignPath Foundation » dans leurs notes de version.

- Auteur, responsable de la revue et approbateur des demandes de signature : [kissifrot](https://github.com/kissifrot).
- Les installateurs stables sont produits à partir du dépôt public par GitHub Actions. Chaque demande de signature de production est approuvée manuellement.
- Kresus conserve les données financières sur l’ordinateur. L’application ne transmet aucune information à un autre système réseau sauf à la demande explicite de la personne qui l’utilise ou l’installe.
