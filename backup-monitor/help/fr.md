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

### Widget
Actifs protégés, obsolètes, en échec et dernière réussite.

## Configuration
| Champ | Rôle |
| --- | --- |
| Type de source | `pbs`, `pve-backup`, `truenas-sync` ou `webhook-push`. |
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
