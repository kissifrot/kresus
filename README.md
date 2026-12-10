# Kresus

Application de bureau de gestion simple des finances familiales, pour les usages français, inspirée de Microsoft Money. L’interface et la documentation sont en français ; le code est en anglais.

- [Spécification et état fonctionnel](SPECIFICATION.md) : fonctionnalités réalisées, règles métier et besoins restant à traiter.
- [Guide de développement](kresus/README.md) : installation, tests, stockage et organisation du code.
- [Captures de référence](references/) pour l’interface.

Le code original de Kresus est distribué sous licence [GNU GPL version 3 uniquement](LICENSE).

## Code signing policy

Les notes de chaque version indiquent le statut de la signature Windows. La signature des versions stables est prévue avec un certificat Certum au nom du mainteneur.

- Auteur, responsable de la revue et approbateur des demandes de signature : [kissifrot](https://github.com/kissifrot).
- Les installateurs stables sont produits à partir du dépôt public par GitHub Actions. Le workflow demande une approbation manuelle avant la signature et vérifie les signatures horodatées avant de créer le brouillon de release.
- Kresus conserve les données financières sur l’ordinateur. L’application ne transmet aucune information à un autre système réseau sauf à la demande explicite de la personne qui l’utilise ou l’installe.
