## À quoi sert ce module
Suivre et administrer vos dépôts GitHub, ceux de votre compte comme ceux des organisations : CI, pull requests, issues, releases et alertes de sécurité.

## Mise en route
1. Sur GitHub, créez un jeton dans **Settings → Developer settings → Personal access tokens**.
2. Ajoutez une instance, collez le jeton et cliquez sur **Tester la connexion**.

### Quel jeton choisir
| Jeton | Couvre | À savoir |
| --- | --- | --- |
| Fine-grained (recommandé) | Un seul compte ou une seule organisation | Renseignez **Propriétaire**. Une instance par organisation. L'organisation doit autoriser ce type de jeton, parfois après approbation d'un de ses administrateurs. Aucun accès aux dépôts où vous êtes collaborateur externe. |
| Classic | Tous les dépôts accessibles à votre compte | Laissez **Propriétaire** vide. Droits très larges : protégez-le en conséquence. Une organisation avec SSO demande d'autoriser le jeton (**Configure SSO**). |

### Droits d'un jeton fine-grained (dépôt)
- Suivi : *Metadata*, *Actions*, *Contents*, *Issues*, *Pull requests*, *Dependabot alerts*, *Code scanning alerts*, *Secret scanning alerts* en lecture.
- Actions courantes : *Actions*, *Issues*, *Pull requests* et *Contents* en écriture.
- Administration : *Administration*, *Secrets* et *Webhooks* en écriture. La création d'un dépôt demande aussi que le jeton couvre tous les dépôts du propriétaire.

### Scopes d'un jeton classic
`repo`, `read:org`, `security_events` ; `workflow` pour relancer des workflows qui modifient les fichiers de workflow ; `admin:repo_hook` pour les webhooks.

## Fonctionnalités
### Vue principale
La recherche et le choix du **Propriétaire** filtrent tous les onglets. Dans **PR et issues** et **Administration**, les zones sont repliées à l'ouverture : cliquez sur un titre pour la déplier.
- **Dépôts** : visibilité, branche par défaut, PR et issues ouvertes, dernier push. **Gérer** ouvre l'administration du dépôt.
- **CI** : dernier run de chaque workflow sur la branche par défaut, échecs en tête. **Relancer**, **Relancer les échecs**, **Arrêter**. Les journaux restent sur GitHub (lien).
- **PR et issues** : commenter, fusionner (commit, squash ou rebase), créer et fermer des issues.
- **Releases** : dernières versions publiées.
- **Sécurité** : alertes Dependabot, analyse du code et secrets exposés. La valeur d'un secret détecté n'est jamais affichée.
- **Administration** (administrateurs) : créer un dépôt, réglages et visibilité, archivage, protection de la branche par défaut, collaborateurs, secrets Actions, webhooks. Les réglages de protection non affichés sont conservés.

### Assistant IA
Les modifications demandent une approbation. La valeur d'un secret Actions, et le secret de signature d'un webhook (obligatoire par cette voie), se saisissent sur la carte d'approbation, jamais dans la conversation. Les outils d'administration sont réservés aux administrateurs et refusés aux clés API.

### Widget
CI en échec, pull requests ouvertes et alertes.

### Alertes
Instance injoignable, workflow en échec, nouvelle alerte de sécurité, jeton expirant dans moins de 7 jours. La pull request en attente de revue depuis 48 heures est désactivée par défaut. À la première collecte d'un dépôt (et après un redémarrage du serveur), l'existant ne déclenche rien.

### Déploiement depuis d'autres modules
Les modules de déploiement (Node.js) proposent les dépôts de cette instance : on choisit l'instance, le dépôt puis la branche. Le jeton reste dans ce module et le périmètre (propriétaire, liste de dépôts) s'applique aussi. Il faut avoir accès au module GitHub et voir l'instance ; une application déjà liée peut ensuite être redéployée par quiconque la gère. Les instances hébergées sur un satellite ne sont pas proposées.

## Configuration
| Champ | Rôle |
| --- | --- |
| Nom de l'instance | Nom affiché. |
| Jeton d'accès personnel | Chiffré, jamais réaffiché. |
| Propriétaire | Compte ou organisation ; vide = tout ce que le jeton voit. |
| Dépôts suivis | `propriétaire/nom` séparés par des virgules ; vide = tous. |
| Intervalle de collecte | 120 à 3600 s (300 par défaut). |
| Autoriser l'administration | Décoché par défaut. Sans lui, aucune modification des réglages des dépôts. |

Au plus 300 dépôts par instance, les plus récemment actifs ; 25 éléments par dépôt et par liste. Avec beaucoup de dépôts, la première collecte prend quelques minutes.

## Dépannage
- **Jeton refusé ou expiré** : créez un nouveau jeton et remplacez-le dans l'instance.
- **L'organisation n'autorise pas ce type de jeton** : un administrateur de l'organisation doit l'autoriser ou l'approuver.
- **Autorisez le jeton pour le SSO** : bouton **Configure SSO** à côté du jeton sur GitHub.
- **Quota de l'API GitHub atteint** : la collecte reprend seule ; allongez l'intervalle ou limitez les dépôts suivis.
- **Alertes de sécurité absentes** : fonction désactivée sur le dépôt, offre sans Advanced Security, ou droit manquant.
