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
Réservé aux administrateurs. Choisir une base, un dépôt et éventuellement un dossier, puis « Sauvegarder ». Le dépôt et le dossier par défaut de l'instance sont repris s'ils sont configurés. L'historique affiche l'état, le chemin et la taille. La restauration se fait avec les outils natifs de la base.

#### Planification
Cocher les bases, choisir la fréquence en heures, le nombre de sauvegardes à conserver et un dépôt, puis « Enregistrer ». La planification écrit dans le dépôt avec les droits d'un administrateur.

- La rétention supprime les plus anciens fichiers **planifiés**, seulement après une nouvelle réussite. Les sauvegardes manuelles ne sont jamais supprimées.
- Si les hôtes ou l'utilisateur de l'URI changent, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde MongoDB en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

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
- **Mode lecture seule actif** : désactivez-le sur l'instance si nécessaire.
- **Erreur d'index** : conflit avec un index existant ou spécification invalide.
- **COLLSCAN** : créez un index sur les champs filtrés.
- **Échec de connexion** : vérifiez l'URI, `authSource` et le pare-feu.
