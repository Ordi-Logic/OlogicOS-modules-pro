## À quoi sert ce module
**MySQL / MariaDB Manager** supervise des serveurs MySQL 8/9 et MariaDB 10.5 à 11 : verrous InnoDB, requêtes lentes, processus, maintenance des tables et console SQL.

## Mise en route
1. Créez un compte à moindre privilège (`PROCESS`, `REPLICATION CLIENT`, `SELECT`).
2. Ajoutez une instance, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble & bases
Connexions, requêtes par seconde, buffer pool, réplication, cluster Galera et taille des bases.

### Processus & verrous
PROCESSLIST filtrable et arbre des verrous InnoDB ; **Tuer la requête** ou **Fermer la connexion** avec confirmation.

### Explorateur & console SQL
Schémas, tables, vues, procédures, aperçu des lignes. Console limitée à 15 s et 500 lignes, export JSON ou CSV.

### Santé des tables
Fragmentation, `ANALYZE TABLE` et `OPTIMIZE TABLE` (administrateurs : verrou et I/O importants).

### Sauvegardes
Réservé aux administrateurs. Choisir une base, un dépôt et éventuellement un dossier, puis « Sauvegarder ». Le dépôt et le dossier par défaut de l'instance sont repris s'ils sont configurés. L'historique affiche l'état, le chemin et la taille. La restauration se fait avec les outils natifs de la base.

#### Planification
Cocher les bases, choisir la fréquence en heures, le nombre de sauvegardes à conserver et un dépôt, puis « Enregistrer ». La planification écrit dans le dépôt avec les droits d'un administrateur.

- La rétention supprime les plus anciens fichiers **planifiés**, seulement après une nouvelle réussite. Les sauvegardes manuelles ne sont jamais supprimées.
- Si l'hôte, le port ou l'utilisateur de l'instance change, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde MySQL en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

### Widget
État, connexions, req/s, verrous bloquants et requêtes lentes.

La sauvegarde de bases est disponible par le Co-Pilote et les outils MCP.

## Configuration
| Champ | Rôle |
| --- | --- |
| Hôte, port | 3306 par défaut. |
| Compte et mot de passe | Chiffrés. |
| Base de connexion initiale | Vide = tout le serveur. |
| TLS, erreurs de certificat | Selon le serveur. |
| Requêtes d'écriture dans la console SQL | Désactivé : lecture seule imposée par le moteur. |
| Dépôt et dossier de sauvegarde | Destination par défaut. |
| Intervalle de collecte (s) | 30. |
| Alertes connexions, verrou, buffer pool | 80 %, 10 s et 90 %. |

## Dépannage
- **Écriture refusée** : la lecture seule est active.
- **Droits insuffisants** : complétez les privilèges (`CONNECTION_ADMIN` pour tuer).
- **Interblocage** ou **délai de verrou** : consultez l'arbre des verrous.
- **Fonction indisponible** : `mysqldump` ou `mariadb-dump` est absent.
