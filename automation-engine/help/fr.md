## À quoi sert ce module
Le **Moteur d'automatisation** exécute des règles « si événement alors actions » entre tous les modules : outils des modules, notifications, courriels, webhooks, fichiers et rapports.

## Mise en route
1. Ajoutez l'instance (une seule).
2. Clonez un modèle (créé désactivé) ou créez une automatisation.
3. **Simuler (Dry Run)**, puis activez.

## Fonctionnalités
### Mes automatisations
Activer, exécuter maintenant, simuler, modifier, supprimer. L'URL d'un webhook n'est affichée qu'une fois ; **Renouveler le jeton** en crée une nouvelle.

### Éditeur
- **Déclencheur** : événement de module, planification (cron ou intervalle fixe), webhook entrant ou manuel.
- **Conditions** : donnée de l'événement, plage horaire ou état d'un module, combinées en ET/OU.
- **Actions** : outil MCP, pause, notification, courriel, webhook HTTP, fichier, rapport, groupe parallèle ; variables `{{…}}`.
- Garde-fous : délai de repos, maximum par heure, profondeur anti-boucle.

### Historique
Détail étape par étape, arguments résolus et résultats, filtres par statut et règle.

### Modèles
Alerte température, appareil inconnu, maintenance nocturne, arrêt d'urgence.

### Widget
Règles actives, succès et erreurs sur 24 h, macros épinglées.

Une règle contenant des actions destructives demande une confirmation à l'activation.

## Configuration
| Champ | Rôle |
| --- | --- |
| Rétention de l'historique (jours) | 30. |
| Exécutions simultanées maximum | 5. |
| Délai maximal d'une exécution (s) | 600. |

## Dépannage
| Message | Que faire |
| --- | --- |
| La règle est incomplète | Remplissez les paramètres « à compléter ». |
| Ignoré (délai de repos, plafond, boucle) | Ajustez les garde-fous. |
| Ignoré (conditions) | Comparez avec le **dernier payload observé**. |
| Hôte interdit | L'adresse du webhook est refusée. |
| Outil introuvable | Le module concerné est absent ou désactivé. |
