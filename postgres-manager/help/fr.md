## À quoi sert ce module
**PostgreSQL Manager** supervise des serveurs PostgreSQL 13 à 17+ : sessions, verrous, requêtes lentes, maintenance et console SQL.

## Mise en route
1. Créez un rôle non superuser, membre de `pg_monitor`.
2. Ajoutez une instance, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble & Bases
Connexions, cache hit, transactions par seconde, réplicas, taille et statistiques par base, extensions.

### Activité & Verrous
Sessions filtrables, verrous bloquants ; **Annuler la requête** ou **Terminer la session**.

### Explorateur & Console SQL
Tables, vues, index, fonctions, aperçu des lignes. Console limitée à 15 s et 500 lignes, export JSON ou CSV.

### Santé & Maintenance
Lignes mortes, bloat, dernier VACUUM, index inutilisés et `VACUUM ANALYZE`.

### Sauvegardes
Réservé aux administrateurs. Choisir une base, un dépôt et éventuellement un dossier, puis « Sauvegarder ». Le dépôt et le dossier par défaut de l'instance sont repris s'ils sont configurés. L'historique affiche l'état, le chemin et la taille. Les sauvegardes sont au format `custom` de `pg_dump` (fichier `.dump`).

#### Planification
Cocher les bases, choisir la fréquence en heures, le nombre de sauvegardes à conserver et un dépôt, puis « Enregistrer ». La planification écrit dans le dépôt avec les droits d'un administrateur.

- L'option **Tester la restauration** vérifie chaque sauvegarde planifiée ; un échec émet l'alerte « Test de restauration PostgreSQL en échec ».
- La rétention supprime les plus anciens fichiers **planifiés**, seulement après une nouvelle réussite. Les sauvegardes manuelles ne sont jamais supprimées.
- Si l'hôte, le port ou l'utilisateur de l'instance change, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde PostgreSQL en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

#### Tester et restaurer
- **Tester** restaure la sauvegarde dans une base temporaire `ologicos_verify_…`, compte les tables, puis supprime cette base.
- **Restaurer** crée une **nouvelle** base. Une base existante n'est jamais écrasée.
- Il faut activer les requêtes d'écriture sur l'instance, et un compte avec le droit `CREATEDB` (et le droit de créer les extensions de la base).
- L'empreinte du fichier est vérifiée avant toute restauration. Les anciennes sauvegardes et les `.sql.gz` se restaurent avec les outils natifs.
- La restauration exécute le code contenu dans la base (fonctions, index) avec le compte de l'instance : ne restaurez pas une base à laquelle des utilisateurs non fiables peuvent ajouter des objets avec un compte superutilisateur.
- Prévoyez de la place pour une copie sur le serveur PostgreSQL, et pour le fichier dans le dossier temporaire d'OlogicOS.

### Widget
État, connexions, cache hit, verrous et requêtes longues.

La sauvegarde de bases est disponible par le Co-Pilote et les outils MCP.

## Configuration
| Champ | Rôle |
| --- | --- |
| Hôte, port | 5432 par défaut. |
| Base de connexion initiale | `postgres`. |
| Compte et mot de passe | Chiffrés. |
| Mode TLS | `disable`, `prefer` (défaut), `require`, `verify-ca`. |
| Requêtes d'écriture dans la console SQL | Désactivé : lecture seule imposée. |
| Dépôt et dossier de sauvegarde | Destination par défaut. |
| Intervalle de collecte (s) | 30. |
| Alertes connexions, verrou, cache | 80 %, 10 s et 90 %. |

## Dépannage
- **Fonction indisponible** : `pg_dump` et `pg_restore` (paquet `postgresql-client`, de préférence de la même version majeure que le serveur) doivent être installés là où tourne OlogicOS. L'image Docker fournit les versions 14 à 19.
- **Écriture refusée** : la lecture seule est active.
- **Droits insuffisants** : ajoutez `pg_monitor` et `CONNECT`.
- **Interblocage** ou **délai de verrou** : consultez les verrous.
- **Index inutilisés** : vérifiez aussi les réplicas avant de supprimer.
