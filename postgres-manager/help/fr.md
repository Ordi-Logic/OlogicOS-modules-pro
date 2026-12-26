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
Réservé aux administrateurs. Choisir une base, un dépôt et éventuellement un dossier, puis « Sauvegarder ». Le dépôt et le dossier par défaut de l'instance sont repris s'ils sont configurés. L'historique affiche l'état, le chemin et la taille. La restauration se fait avec les outils natifs de la base.

#### Planification
Cocher les bases, choisir la fréquence en heures, le nombre de sauvegardes à conserver et un dépôt, puis « Enregistrer ». La planification écrit dans le dépôt avec les droits d'un administrateur.

- La rétention supprime les plus anciens fichiers **planifiés**, seulement après une nouvelle réussite. Les sauvegardes manuelles ne sont jamais supprimées.
- Si l'hôte, le port ou l'utilisateur de l'instance change, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde PostgreSQL en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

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
- **Écriture refusée** : la lecture seule est active.
- **Droits insuffisants** : ajoutez `pg_monitor` et `CONNECT`.
- **Interblocage** ou **délai de verrou** : consultez les verrous.
- **Index inutilisés** : vérifiez aussi les réplicas avant de supprimer.
