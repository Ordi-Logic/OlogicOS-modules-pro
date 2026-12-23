## À quoi sert ce module
**Node.js / PM2** déploie et administre des applications Node.js gérées par PM2, sur un hôte Linux (SSH) ou dans un conteneur Docker.

## Mise en route
1. Déclarez une machine Linux ou un hôte Docker.
2. Ajoutez une instance et choisissez la machine ; les prérequis sont installés au besoin.
3. Dans **Déploiement**, envoyez un ZIP ou partez d'un modèle.

## Fonctionnalités
### État
Processus, CPU, mémoire, redémarrages ; démarrer, arrêter, recharger, supprimer.

### Déploiement
Archive .zip (100 Mo maximum, `package.json` à la racine, sans `node_modules`) ou modèle ; retour à une version conservée.

### .env
Variables secrètes, masquées ; redémarrez pour appliquer.

### Scripts
Exécuter les scripts de `package.json`.

### PM2
Point d'entrée, mode cluster, instances, limite mémoire, cron, port, dossiers persistants.

### Journaux
Sortie et erreurs, avec suivi.

### Hôte
Vérifier et installer les prérequis ou le conteneur.

### Widget
Applications en ligne, arrêtées, en erreur, CPU et RAM.

Un projet peut être exposé par Traefik et monté comme stockage dans le gestionnaire de fichiers.

## Configuration
| Champ | Rôle |
| --- | --- |
| Type de machine, machine cible | `ssh` ou `docker`. |
| Mode d'exécution | `native` ou `docker`. |
| Dossier des applications | `/srv/ologicos-apps`. |
| Version de Node.js | 24 (défaut) ou 22. |
| Conteneur, réseau, ports publiés | Mode Docker ; ex. `3000-3019:3000-3019`. |
| Intervalle de collecte (s) | 60. |

## Dépannage
| Message | Que faire |
| --- | --- |
| Droits root ou sudo requis | Utilisez un compte avec sudo sans mot de passe. |
| Outil manquant | Onglet **Hôte**. |
| Application ne reste pas en ligne | La version précédente est rétablie : lisez les journaux. |
| Port déjà utilisé | Un port distinct par projet. |
| Archive refusée | Retirez liens symboliques et chemins dangereux. |
