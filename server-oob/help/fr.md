## À quoi sert ce module
**iDRAC / IPMI (gestion hors bande)** supervise le matériel de serveurs physiques via leur BMC (Redfish et IPMI) : thermique, alimentation, inventaire et journaux.

## Mise en route
1. Activez Redfish et/ou IPMI over LAN sur le BMC.
2. Ajoutez une instance, puis **Tester la connexion**.

## Fonctionnalités
### Vue d'ensemble
Consommation, températures, ventilateurs, historique, alimentation et LED d'identification.

### Thermique & ventilateurs
Capteurs et, si autorisé, contrôle manuel (Dell ou Supermicro, par IPMI).

### Inventaire matériel
Identité, firmware, alimentations, disques et mémoire.

### Journaux BMC (SEL)
Consulter, filtrer, vider.

### Widget
Température, consommation, alimentation et alertes.

Les actions d'alimentation demandent une confirmation ; hormis l'arrêt propre, elles peuvent faire perdre des données.

## Configuration
| Champ | Rôle |
| --- | --- |
| Constructeur / profil | `dell-idrac`, `supermicro-ipmi`, `generic-redfish`, `generic-ipmi`. |
| Protocole | `redfish`, `ipmi` ou `hybrid`. |
| Hôte, port HTTPS, compte | Accès au BMC. |
| Ignorer les erreurs de certificat | Activé par défaut. |
| Intervalle de collecte (s) | 15. |
| Contrôle manuel des ventilateurs | Désactivé par défaut. |
| Seuil de sécurité thermique (°C) | 75. |

Au-dessus du seuil, les ventilateurs repassent en automatique et le mode manuel reste verrouillé.

## Dépannage
| Message | Que faire |
| --- | --- |
| Commande IPMI en échec | Activez IPMI over LAN ; vérifiez `ipmitool`. |
| Non pris en charge | Ce profil ou protocole ne le permet pas. |
| Fail-safe verrouillé | Attendez le retour sous le seuil. |
