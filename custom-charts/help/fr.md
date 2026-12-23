## À quoi sert ce module
Le **Studio de graphiques** superpose sur une même grille temporelle des métriques de n'importe quel module, avec double axe Y, seuils et modèles.

## Mise en route
1. Créez une instance : elle correspond à un tableau.
2. **Éditer** → **+ Ajouter un graphique**, puis des séries (module, instance, métrique).
3. **Enregistrer**.

## Fonctionnalités
### Tableau
Fenêtre temporelle de 15 min à 30 j, zoom, export CSV et PNG, duplication.

### Éditeur
Jusqu'à 6 graphiques : courbe, aire, barres, jauge ou KPI. Agrégation, unité, axe gauche ou droit, multiplicateur, décalage, seuil et couleur. Titres en français et en anglais, aperçu en direct.

### Sources
- **Métrique** d'un module.
- **Base de données** en lecture seule : table, requête SELECT, find ou agrégation.
- **Sondes personnalisées** : extraire une valeur d'un événement, pour les modules sans historique.

### Modèles
Énergie et thermique, bande passante, santé du calcul (selon les modules présents).

### Widget
Les graphiques du tableau.

## Configuration
| Champ | Rôle |
| --- | --- |
| Rafraîchissement (s) | 30. |
| Fenêtre par défaut | `1h`, `6h` (défaut), `24h` ou `7d`. |

## Dépannage
- **Données partielles** : l'historique conservé est plus court que la fenêtre demandée.
- **Accès au module refusé** : vous n'avez pas accès au module de la série.
- **Source introuvable** : l'instance a été supprimée.
- **Requête lente** : avec SQL, ajoutez `ORDER BY date DESC` (5000 lignes au maximum).
