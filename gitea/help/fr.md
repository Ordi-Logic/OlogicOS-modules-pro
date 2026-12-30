## À quoi sert ce module
Suivre et administrer les dépôts d'un serveur Gitea : CI (Gitea Actions), pull requests, issues et releases.

## Mise en route
1. Dans Gitea, ouvrez **Paramètres → Applications** et créez un jeton.
2. Ajoutez une instance, saisissez l'adresse de Gitea et le jeton, puis cliquez sur **Tester la connexion**.

L'adresse doit être la même que celle configurée dans Gitea (`ROOT_URL`), sinon les liens vers Gitea n'apparaissent pas.

Pour installer un serveur Gitea depuis OlogicOS : **Catalogue d'applications → Gitea**. Terminez aussitôt l'installation dans Gitea en créant le compte administrateur.

### Droits du jeton
| Usage | Portées à cocher |
| --- | --- |
| Suivi | `read:user`, `read:repository`, `read:issue`, `read:organization` |
| Actions courantes | en plus : `write:repository`, `write:issue` |
| Administration | en plus : `write:organization` (dépôt dans une organisation), `write:user` (dépôt personnel) |

Le compte du jeton doit aussi avoir les droits voulus sur le dépôt : l'administration demande d'en être administrateur.

### Versions de Gitea
| Version | Disponible |
| --- | --- |
| 1.24 | Dépôts, PR, issues, releases, administration |
| 1.25 | Plus la liste des workflows |
| 1.26 | Plus la relance |
| 29 | Plus l'arrêt d'un workflow en cours |

Forgejo n'est pas pris en charge.

## Fonctionnalités
### Vue principale
La recherche et le choix du **Propriétaire** filtrent tous les onglets.
- **Dépôts** : visibilité, branche par défaut, PR et issues ouvertes, dernière activité. **Gérer** ouvre l'administration du dépôt.
- **CI** : dernier run de chaque workflow sur la branche par défaut, échecs en tête. **Relancer**, **Relancer les échecs**, **Arrêter**. Les journaux restent sur Gitea (lien).
- **PR et issues** : commenter, fusionner (commit, squash ou rebase), créer et fermer des issues.
- **Releases** : dernières versions publiées.
- **Administration** (administrateurs) : créer un dépôt, réglages et visibilité, archivage, protection de la branche par défaut, collaborateurs, secrets Actions, webhooks (URL https).

La protection porte sur la règle au nom de la branche : une règle à motif (`release/*`) n'est pas affichée. Sans revue exigée, une règle créée ici laisse le push direct ; avec des revues, il est bloqué.

### Assistant IA
Les modifications demandent une approbation. La valeur d'un secret Actions et le secret de signature d'un webhook se saisissent sur la carte d'approbation, jamais dans la conversation. Les outils d'administration sont réservés aux administrateurs et refusés aux clés API.

### Widget
CI en échec et pull requests ouvertes.

### Alertes
Instance injoignable et workflow en échec. La pull request en attente de revue depuis 48 heures est désactivée par défaut. À la première collecte d'un dépôt (et après un redémarrage du serveur), l'existant ne déclenche rien.

### Déploiement depuis d'autres modules
Les modules de déploiement (Node.js) proposent les dépôts de cette instance : on choisit l'instance, le dépôt puis la branche. Le jeton reste dans ce module et le périmètre (propriétaire, liste de dépôts) s'applique aussi. Il faut avoir accès au module Gitea et voir l'instance ; une application déjà liée peut ensuite être redéployée par quiconque la gère. Les instances hébergées sur un satellite ne sont pas proposées.

## Configuration
| Champ | Rôle |
| --- | --- |
| Nom de l'instance | Nom affiché. |
| Adresse de Gitea | `http(s)://hôte[:port][/chemin]`. |
| Jeton d'accès | Chiffré, jamais réaffiché. À ressaisir si l'adresse change. |
| Propriétaire | Compte ou organisation ; vide = tout ce que le jeton voit. |
| Dépôts suivis | `propriétaire/nom` séparés par des virgules ; vide = tous. |
| Ignorer les erreurs de certificat | Décoché par défaut. À cocher seulement pour un certificat auto-signé sur un réseau de confiance. |
| Intervalle de collecte | 120 à 3600 s (300 par défaut). |
| Autoriser l'administration | Décoché par défaut. Sans lui, aucune modification des réglages des dépôts. |

Au plus 300 dépôts par instance ; 25 éléments par dépôt et par liste.

## Dépannage
- **Jeton refusé ou expiré** : créez un nouveau jeton et remplacez-le dans l'instance.
- **Droit insuffisant** : portée manquante sur le jeton, ou compte sans droit sur le dépôt.
- **Non pris en charge par cette version** : mettez Gitea à jour (tableau ci-dessus).
- **Secrets et `http`** : sur une adresse en `http`, le jeton et les secrets circulent en clair ; préférez `https`.
