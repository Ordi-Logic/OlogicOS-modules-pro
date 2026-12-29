## À quoi sert ce module
**MongoDB Manager** supervise des instances MongoDB (autonome ou replica set), explore les données, gère les index et aide à diagnostiquer les performances.

## Mise en route
1. Créez un compte MongoDB à moindre privilège.
2. Ajoutez une instance avec l'URI `mongodb://` ou `mongodb+srv://`, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble & métriques
Version, connexions, cache, opérations par seconde, replica set (rôle, santé, lag) et alertes.

### Explorateur & console JSON
Requêtes `find` ou agrégation avec filtre, projection et tri ; tableau ou arbre JSON ; **Explain Plan** (signale un COLLSCAN).

### Index
Lister, créer (unique, sparse, TTL) et supprimer.

### Opérations actives
Voir les opérations en cours et les interrompre.

### Sauvegardes
Réservé aux administrateurs. Choisir une base, un dépôt et éventuellement un dossier, puis « Sauvegarder ». Le dépôt et le dossier par défaut de l'instance sont repris s'ils sont configurés. L'historique affiche l'état, le chemin et la taille. Les sauvegardes sont des archives `mongodump` (`.archive.gz`).

#### Planification
Cocher les bases, choisir la fréquence en heures, le nombre de sauvegardes à conserver et un dépôt, puis « Enregistrer ». La planification écrit dans le dépôt avec les droits d'un administrateur.

- L'option **Tester la restauration** vérifie chaque sauvegarde planifiée ; un échec émet l'alerte « Test de restauration MongoDB en échec ».
- La rétention supprime les plus anciens fichiers **planifiés**, seulement après une nouvelle réussite. Les sauvegardes manuelles ne sont jamais supprimées.
- Si les hôtes ou l'utilisateur de l'URI changent, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde MongoDB en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

#### Tester et restaurer
- **Tester** restaure la sauvegarde dans une base temporaire `ologicos_verify_…`, compte les collections, puis supprime cette base.
- **Restaurer** crée une **nouvelle** base. Une base existante n'est jamais écrasée.
- Il faut désactiver le mode lecture seule de l'instance, et un compte autorisé à créer et supprimer des bases.
- Les utilisateurs et rôles de la base d'origine ne sont pas restaurés.
- L’empreinte du fichier est vérifiée avant toute restauration. Les sauvegardes faites avant cette version se restaurent avec les outils natifs.

### Widget
Opérations par seconde, replica set et alertes.

L'explorateur et les actions sont réservés aux administrateurs et opérateurs. La sauvegarde de bases est disponible par le Co-Pilote et les outils MCP, avec le dépôt configuré ci-dessous.

## Configuration
| Champ | Rôle |
| --- | --- |
| URI de connexion | Chiffrée. |
| TLS, certificats invalides | Selon le serveur. |
| Mode lecture seule | Activé par défaut : bloque index et killOp. |
| Dépôt et dossier de sauvegarde | Destination par défaut des sauvegardes. |
| Intervalle de collecte (s) | 30. |
| Seuils : lag (s), pool (%), opération lente (s) | 10, 85 et 2. |

## Dépannage
- **Fonction indisponible** : `mongodump` et `mongorestore` (paquet `mongodb-database-tools`) doivent être installés là où tourne OlogicOS (fournis par l'image Docker amd64 ; le script d'installation tente de les ajouter en mode local). Sinon, installez le paquet depuis le dépôt officiel MongoDB puis relancez l'opération.
- **Mode lecture seule actif** : désactivez-le sur l'instance si nécessaire.
- **Erreur d'index** : conflit avec un index existant ou spécification invalide.
- **COLLSCAN** : créez un index sur les champs filtrés.
- **Échec de connexion** : vérifiez l'URI, `authSource` et le pare-feu.
