## À quoi sert ce module
**Report Studio** compose des rapports à partir des données de vos modules, les archive, les imprime et les exporte (PDF, HTML, Markdown, CSV).

## Mise en route
1. Ajoutez l'instance (une seule).
2. Dans la bibliothèque, **Personnaliser** un modèle prédéfini ou **Nouveau modèle**.
3. **Générer le rapport**.

## Fonctionnalités
### Bibliothèque de modèles
Modèles par catégorie, période (24 h, 7 jours, 30 jours ou personnalisée), synthèse IA et livraison.

### Constructeur de rapport
Blocs : synthèse, grille KPI, tableau de module, graphique, journal d'alertes, texte libre et extraction de base de données (lecture seule, regroupements et sous-totaux). Sommaire, pagination, logo, planification et aperçu en direct.

### Données visibles
Un rapport ne lit que les équipements que son auteur peut voir : les instances privées d'autres utilisateurs en sont exclues. Un rapport planifié lit avec les droits de la dernière personne qui a enregistré le modèle (un modèle enregistré avant cette règle lit tout : réenregistrez-le). Une archive n'est lisible que par les personnes qui voient toutes les instances qu'elle reprend, par son auteur et par les administrateurs (les archives antérieures à cette règle restent lisibles selon les seuls modules).

### Archives & historique
Consulter, imprimer (aussi sur une imprimante réseau), télécharger, exporter, supprimer.

### Widget
Derniers rapports, favoris en un clic et prochaines planifications.

La livraison automatique passe par les connecteurs (stockage, courriel, notifications) ou une imprimante.

## Configuration
| Champ | Rôle |
| --- | --- |
| Nom de l'organisation | Affiché sur les rapports. |
| Format papier, orientation | A4 ou Letter ; portrait ou paysage. |
| Conservation des archives (jours) | 365. |
| Autoriser la synthèse IA | Activé. |

Le logo personnalisé (PNG, JPEG ou SVG, 100 Ko) se choisit dans les réglages.

## Dépannage
- **Sources indisponibles** : le rapport le signale ; vérifiez les modules et vos droits.
- **Enregistrement refusé** : une grille KPI demande 2 à 6 indicateurs.
- **Requête refusée** : seuls `SELECT` et `WITH` sont acceptés.
- **Échec d'impression** : vérifiez l'imprimante ; les autres livraisons continuent.
