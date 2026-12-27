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
Réservé aux administrateurs. Choisir une base, un dépôt et éventuellement un dossier, puis « Sauvegarder ». Le dépôt et le dossier par défaut de l'instance sont repris s'ils sont configurés. L'historique affiche l'état, le chemin et la taille. Les sauvegardes sont en SQL compressé (`.sql.gz`).

#### Planification
Cocher les bases, choisir la fréquence en heures, le nombre de sauvegardes à conserver et un dépôt, puis « Enregistrer ». La planification écrit dans le dépôt avec les droits d'un administrateur.

- L'option **Tester la restauration** vérifie chaque sauvegarde planifiée ; un échec émet l'alerte « Test de restauration MySQL en échec ».
- La rétention supprime les plus anciens fichiers **planifiés**, seulement après une nouvelle réussite. Les sauvegardes manuelles ne sont jamais supprimées.
- Si l'hôte, le port ou l'utilisateur de l'instance change, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde MySQL en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

#### Tester et restaurer
- **Tester** restaure la sauvegarde dans une base temporaire `ologicos_verify_…`, compte les tables, puis supprime cette base.
- **Restaurer** crée une **nouvelle** base. Une base existante n'est jamais écrasée.
- Il faut activer les requêtes d'écriture sur l'instance, et un compte autorisé à créer et supprimer des bases.
- La restauration exécute le SQL de la sauvegarde avec le compte de l'instance : ne restaurez pas une base à laquelle des utilisateurs non fiables peuvent ajouter des objets avec un compte privilégié.
- Les événements planifiés restaurés sont **désactivés** : réactivez-les à la main si nécessaire.
- Les vues, procédures et déclencheurs gardent leur `DEFINER` : un compte sans le droit de le définir fait échouer la restauration.
- L’empreinte du fichier est vérifiée avant toute restauration. Les sauvegardes faites avant cette version se restaurent avec les outils natifs.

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
- **Restauration indisponible** : le client `mariadb` ou `mysql` doit être installé là où tourne OlogicOS (fourni par l'image Docker).
- **Écriture refusée** : la lecture seule est active.
- **Droits insuffisants** : complétez les privilèges (`CONNECTION_ADMIN` pour tuer).
- **Interblocage** ou **délai de verrou** : consultez l'arbre des verrous.
- **Fonction indisponible** : `mysqldump` ou `mariadb-dump` est absent.
