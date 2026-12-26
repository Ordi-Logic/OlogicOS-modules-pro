## À quoi sert ce module
**Sauvegardes & Intégrité** surveille la santé et la fraîcheur (RPO) de vos sauvegardes : Proxmox Backup Server, vzdump de Proxmox VE, TrueNAS, ou tout outil qui envoie ses résultats par webhook.

## Mise en route
1. Ajoutez une instance et choisissez le **Type de source**.
2. Source API : URL et jeton, puis **Tester la connexion**.
3. Ingestion webhook : **Générer un jeton** (affiché une seule fois), enregistrez, puis configurez votre script.

## Fonctionnalités
### Matrice de protection (RPO)
État de chaque actif (sain, avertissement, obsolète, échec), dernière réussite, points de restauration, intégrité. **Vérifier l'intégrité** lit tous les blocs.

### Historique des tâches
Sauvegardes, vérifications, prune, GC, réplications ; détail des erreurs et journal complet.

### Datastores & capacité
Occupation, déduplication, lancement d'un garbage collection.

### Intégration Webhook / API
URL d'ingestion et exemples curl, PowerShell et Node.js. Champs : `assetId`, `assetName`, `assetType`, `status` (`success`, `warning`, `failed`), `sizeBytes`, `durationSec`, `errorMessage`, `timestamp`.

### Source « OlogicOS » (bases de données)
Choisir le type de source **Sauvegardes faites par OlogicOS**. Aucune URL ni jeton. Le moniteur reçoit les sauvegardes manuelles et planifiées des gestionnaires de bases (PostgreSQL pour l'instant).

- Une base apparaît à sa première sauvegarde, réussie ou non. Une base jamais sauvegardée ni planifiée n'est pas listée.
- Réglez le RPO au-dessus de la fréquence de planification (26 h pour une sauvegarde quotidienne).
- Les bases d'une instance privée ne sont montrées que dans un moniteur privé du même propriétaire.
- L'alerte d'échec est émise par le gestionnaire de base ; le moniteur alerte en cas de sauvegarde trop ancienne.
- Une sauvegarde terminée juste avant un redémarrage d'OlogicOS peut ne pas être reprise ; la suivante le sera.

### Widget
Actifs protégés, obsolètes, en échec et dernière réussite.

## Configuration
| Champ | Rôle |
| --- | --- |
| Type de source | `pbs`, `pve-backup`, `truenas-sync`, `webhook-push` ou `ologicos`. |
| URL de l'API, identifiant et secret du jeton | Sources interrogées (`utilisateur@realm!jeton`). |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Âge maximal d'une sauvegarde – RPO (heures) | 26. |
| Intervalle de collecte (s) | 120. |

## Dépannage
- **Obsolète** : la dernière réussite dépasse le RPO.
- **Dernier point non vérifié** : lancez une vérification.
- **Ressaisissez le secret** : la cible a changé.
- **Action non supportée** : ce type de source ne la permet pas.
- **Trop de requêtes** : espacez les envois.
