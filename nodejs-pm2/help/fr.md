## À quoi sert ce module
**Node.js / PM2** déploie et administre des applications Node.js gérées par PM2, sur un hôte Linux (SSH) ou dans un conteneur Docker.

## Mise en route
1. Déclarez une machine Linux ou un hôte Docker.
2. Ajoutez une instance et choisissez la machine ; les prérequis sont installés au besoin.
3. Dans **Déploiement**, envoyez un ZIP, partez d'un modèle ou chargez un dépôt GitHub.

## Fonctionnalités
### État
Processus, CPU, mémoire, redémarrages ; démarrer, arrêter, recharger, supprimer.

### Déploiement
Archive .zip (100 Mo maximum, `package.json` à la racine, sans `node_modules`) ou modèle ; retour à une version conservée.

Les 5 dernières versions sont conservées. **Supprimer** en efface une définitivement ; la version en service ne peut pas être supprimée.

### Depuis GitHub
Saisissez l'adresse du dépôt (`https://github.com/propriétaire/dépôt`) et, au besoin, une branche, un tag ou un commit. Le serveur vérifie qu'il s'agit d'un projet Node.js (`package.json` à la racine, avec `scripts.start` ou un fichier d'entrée) puis le déploie ; un script `build` est exécuté. **Mettre à jour** redéploie la dernière version.

Pour suivre les releases plutôt qu'une branche, choisissez **Suivre : Dernière release** : la dernière release publiée est déployée (brouillons et préversions ignorés), et **Mettre à jour** passe à la suivante quand elle paraît. Pour figer une version, saisissez son tag.

Dépôt privé : dans GitHub, *Settings → Developer settings → Fine-grained tokens*, créez un jeton limité à ce dépôt avec **Contents : Read-only**. Il est conservé chiffré sur le serveur, jamais envoyé à la machine. Pour le remplacer, saisissez le nouveau puis **Mettre à jour**.

Non pris en charge : sous-dossier d'un monorepo, liens symboliques, sous-modules, Git LFS, GitHub Enterprise.

### Depuis un dépôt GitHub / Gitea
Si le module **GitHub** ou **Gitea** a une instance, choisissez **Dépôt GitHub / Gitea** : instance, dépôt, puis branche. Aucun jeton à saisir : il reste dans le module d'origine, dont le périmètre (propriétaire, liste de dépôts) s'applique. **Mettre à jour** redéploie la dernière version de la branche choisie, ou la dernière release avec **Suivre : Release → Dernière release** (une release précise reste figée) ; quiconque gère l'application peut le faire. Il faut avoir accès au module d'origine pour créer ou changer la liaison. Indisponible pour une instance hébergée sur un satellite.

### .env
Variables secrètes, masquées ; redémarrez pour appliquer.

Une mise à jour (ZIP ou GitHub) conserve le `.env` du serveur, même si le paquet en contient un. Les autres fichiers `.env.*` de la version en service sont recopiés, sauf si le paquet fournit un fichier du même nom.

### Scripts
Exécuter les scripts de `package.json`.

### PM2
Point d'entrée, mode cluster, instances, limite mémoire, cron, port, dossiers persistants.

Avec **Lancement** = « Script npm » (choisi au premier déploiement quand le script `start` n'est pas un simple `node fichier.js`), le **Mode d'exécution** et « Charger le .env au lancement » sont grisés. Passez **Lancement** sur « Fichier Node.js » et indiquez le **Point d'entrée** pour les activer.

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
| Déployée, mais ne démarre pas | Nouvelle application : elle est conservée. Complétez son `.env`, puis redémarrez-la. |
| Port déjà utilisé | Un port distinct par projet. |
| Archive refusée | Retirez liens symboliques et chemins dangereux. |
| Dépôt introuvable | Vérifiez l'adresse ; pour un dépôt privé, l'accès du jeton. |
| Jeton GitHub refusé | Créez-en un nouveau, saisissez-le puis **Mettre à jour**. |
