## À quoi sert ce module
**Traefik** installe ou rattache un reverse proxy Traefik et publie vos services OlogicOS.

## Mise en route
1. Ajoutez une instance et choisissez le mode : Docker, binaire Linux ou Traefik existant.
2. Définissez le **Domaine de base** et, si besoin, Let's Encrypt.
3. **Installer / appliquer** (ou **Publier / appliquer**).

## Fonctionnalités
### Vue d'ensemble
Santé, services publiés et non publiés avec la raison, certificats.

### Services exposés
Cochez **Exposer**, avec sous-domaine et domaine.

Un Serveur Web **répliqué** sur plusieurs nœuds est réparti entre eux : un visiteur reste sur le même nœud, et un nœud qui ne répond plus est écarté. En Docker, chaque nœud doit renseigner `OLOGICOS_ADVERTISE_HOST`. Une adresse amont saisie à la main désactive la répartition.

### Routes manuelles
Routes vers des services hors OlogicOS et middlewares : authentification, HTTPS, liste d'IP, limite de débit, préfixe, en-têtes de sécurité.

### Plugins
Installez ou retirez les plugins middleware du **Catalogue Traefik** (administrateur, modes Docker et binaire Linux, Traefik 3.5 ou plus, instance déjà installée). Traefik redémarre à chaque changement. L'installation crée un middleware du même nom, proposé dans les **Services exposés** et les **Routes manuelles**. Il est **À configurer** : ouvrez **Paramètres** et remplissez le formulaire, déduit de l'exemple du plugin (les valeurs en grisé ne sont pas enregistrées). Le **Mode JSON** permet d'ajouter les options absentes. Ce formulaire n'indique ni les options obligatoires ni les valeurs permises : voir la documentation du plugin. Tant que le plugin refuse sa configuration, les routes qui l'utilisent sont désactivées. Les options sont chiffrées ; les valeurs sensibles sont masquées « ******** » et conservées si vous ne les changez pas. Retirer un plugin supprime ses middlewares s'ils ne sont plus utilisés.

Un plugin est du code tiers : vérifiez son dépôt avant de l'installer.

### Journaux
Messages de Traefik.

### En direct
Routeurs et services actifs.

### Widget
État, routes publiées et erreurs.

### Certificats OlogicOS
Option « Utiliser les certificats OlogicOS partagés du coffre-fort » : les certificats du module Certificats visibles « partagés » sont installés dans Traefik et remplacés à chaque renouvellement. Une route dont tous les noms sont couverts n'utilise plus Let's Encrypt de Traefik. Les clés privées sont copiées sur la machine de Traefik.

## Configuration
| Champ | Rôle |
| --- | --- |
| Mode, hôte cible, version | `docker`, `native` ou `external`. |
| Ports HTTP, HTTPS, API | 80, 443, 8099. |
| Mot de passe de l'API | 12 caractères minimum. |
| Domaine de base et supplémentaires | Noms publiés. |
| Publier les services exposés | Activé. |
| Let's Encrypt, e-mail, fournisseur et jeton DNS | `none`, `http`, `tls`, `dns`. |
| Traefik existant : URL d'API, publication, dossier, entrypoints | Rattachement ; seul un fichier `ologicos-….yml` est écrit. |

## Dépannage
| Message | Que faire |
| --- | --- |
| Domaine de base non défini | Renseignez-le. |
| Hôte non joignable | Vérifiez l'adresse amont. |
| Dossier non surveillé | Vérifiez `providers.file.directory`. |
| Authentification refusée par l'API | Vérifiez utilisateur et mot de passe. |
| Traefik ne répond pas après le changement | Plugin incompatible ou hôte sans Internet : la configuration précédente est remise. Consultez les **Journaux**. |
| Traefik ne démarre plus, avec des plugins | Il les télécharge au démarrage : rétablissez l'accès Internet ou retirez-les. |
