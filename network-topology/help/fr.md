## À quoi sert ce module
La **Cartographie réseau** dessine automatiquement une carte L2/L3 et virtualisation en recoupant les données des autres modules.

## Mise en route
1. Configurez des modules sources (équipements réseau, Wi-Fi, hyperviseurs…).
2. Ajoutez l'instance (une seule).
3. **Ouvrir la carte**, puis **Recalculer la topologie** au besoin.

## Fonctionnalités
### Carte
Disposition hiérarchique, radiale ou personnalisée (positions sauvegardées), filtre par VLAN, recherche par nom, IP ou MAC.

### Couches
VM et LXC, clients Wi-Fi, hôtes découverts, infrastructure seule, masquage des appareils hors ligne.

### Inspection
Détails d'un équipement ou d'un lien (débit, PoE, VLAN, confiance) et ouverture dans le module source.

### Widget
Aperçu radar, nombre d'équipements et liens coupés.

### Visibilité
La carte ne contient que les équipements appris des instances que vous voyez : les instances privées d'un autre utilisateur n'y apparaissent pas, sauf pour un administrateur.

## Configuration
| Champ | Rôle |
| --- | --- |
| Recalcul automatique (s) | 60. |
| Source périmée après (min) | 15. |
| Conserver les appareils hors ligne (jours) | 14. |
| Afficher les VM/LXC par défaut | Désactivé. |

## Dépannage
- **Aucun équipement corrélé** : ajoutez des modules sources et attendez une collecte.
- **Source indisponible** : les données précédentes sont conservées.
- **Lien manquant** : activez LLDP ou CDP sur les équipements.
- **Disposition modifiée ailleurs** : rechargez avant de modifier.
