## À quoi sert ce module
**SQL Server Manager** supervise Microsoft SQL Server : performance (DMV), sauvegardes, index, blocages et jobs SQL Server Agent.

## Mise en route
1. Créez un compte à moindre privilège (`VIEW SERVER STATE`, `VIEW ANY DEFINITION`, lecture de `msdb`).
2. Ajoutez une instance, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble & performance
Mémoire, CPU, buffer pool, sessions, Page Life Expectancy et batch requests/s.

### Bases de données & sauvegardes
État, tailles et dernières sauvegardes Full, Diff et Log.

### Index & optimisation
Index fragmentés (**Reorganize**, **Rebuild**) et index manquants.

### Activité & blocages
Arbre des blocages, sessions et **Kill Session**.

### Jobs SQL Agent
Statut, historique et démarrage (absent de l'édition Express).

### Console T-SQL
Requêtes avec export CSV ou JSON.

### Sauvegardes
Réservé aux administrateurs. Choisir une base, éventuellement un dossier **sur le serveur SQL**, puis « Sauvegarder ». Le fichier `.bak` reste sur le serveur SQL. L'historique affiche l'état et le chemin.

#### Planification
Cocher les bases, choisir la fréquence en heures et éventuellement un dossier sur le serveur SQL, puis « Enregistrer ».

- Aucune rétention : les fichiers `.bak` restent sur le serveur SQL, prévoyez leur purge.
- Si l'hôte, le port, l'instance SQL ou l'utilisateur change, la planification est suspendue jusqu'à son réenregistrement.
- Tout échec émet l'alerte « Sauvegarde SQL Server en échec ». Le suivi de fraîcheur se fait dans « Sauvegardes & Intégrité » (source « OlogicOS »).

### Widget
PLE, req/s, blocages, sauvegardes en retard et jobs en échec.

La sauvegarde de bases est disponible par le Co-Pilote et les outils MCP.

## Configuration
| Champ | Rôle |
| --- | --- |
| Hôte, port, instance nommée | 1433 ; l'instance nommée remplace le port. |
| Compte et mot de passe | Chiffrés. |
| Chiffrer, certificat serveur | Activés par défaut. |
| Mode lecture seule | Activé : bloque KILL, index, jobs et écritures. |
| Seuil de sauvegarde Full (heures) | 24. |
| Dossier de sauvegarde | Chemin côté serveur SQL. |
| Collecte, seuils PLE et blocage (s) | 30, 300 et 10. |

## Dépannage
- **Mode lecture seule actif** : désactivez-le pour agir.
- **Sauvegardes illisibles** : droits sur `msdb`.
- **Agent indisponible** : service arrêté, droits ou édition Express.
- **Droits insuffisants** : complétez les permissions.
