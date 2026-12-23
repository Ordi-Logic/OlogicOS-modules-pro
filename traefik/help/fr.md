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

### Routes manuelles
Routes vers des services hors OlogicOS et middlewares : authentification, HTTPS, liste d'IP, limite de débit, préfixe, en-têtes de sécurité.

### Journaux
Messages de Traefik.

### En direct
Routeurs et services actifs.

### Widget
État, routes publiées et erreurs.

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
