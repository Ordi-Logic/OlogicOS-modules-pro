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
| Intervalle Redfish / IPMI (s) | 15. |
| Lire les capteurs par SNMP | Désactivé par défaut ; profils `dell-idrac` et `supermicro-ipmi`. |
| Intervalle SNMP (s) | 15 (minimum 5). |
| Version, port, communauté ou compte SNMPv3 | Accès SNMP en lecture seule. |
| Contrôle manuel des ventilateurs | Désactivé par défaut. |
| Seuil de sécurité thermique (°C) | 75. |

Au-dessus du seuil, les ventilateurs repassent en automatique et le mode manuel reste verrouillé.

## Collecte par SNMP
Plus légère que Redfish : à activer si la collecte est lente. Activez d'abord l'agent SNMP dans les réglages réseau de l'iDRAC, de préférence en SNMPv3.

| Données | Sans SNMP | Avec SNMP |
| --- | --- | --- |
| Capteurs, alimentation, santé | Intervalle Redfish / IPMI | Intervalle SNMP |
| Identité, LED | Intervalle Redfish / IPMI | 300 s |
| Firmware BMC | 30 s | 300 s |
| Disques, mémoire, SEL | 120 s au moins | 120 s au moins |

Si SNMP ne répond pas, les capteurs sont lus par Redfish / IPMI et l'instance passe en état dégradé. Une action (alimentation, LED) relit tout de suite l'identité. Les ventilateurs n'affichent pas de pourcentage en SNMP. Les actions restent en Redfish / IPMI.

### Supermicro
Le SNMP du BMC ne donne que les températures et les ventilateurs (en tr/min ou en %, selon le firmware). La consommation, les blocs d'alimentation, l'état d'alimentation et la santé restent lus par Redfish / IPMI à l'intervalle habituel : réglez-le plus long (60 s par exemple) pour alléger le BMC. Selon le modèle, SNMPv3 peut demander une licence Supermicro.

Serveur éteint, le BMC Supermicro renvoie 0 pour les capteurs : OlogicOS le confirme par Redfish / IPMI et n'y voit pas une panne. Si le serveur est allumé et que les valeurs restent à 0, SNMP est signalé en échec et les capteurs sont lus par Redfish / IPMI.

## Dépannage
| Message | Que faire |
| --- | --- |
| SNMP : échec | Vérifiez que l'agent SNMP de l'iDRAC est activé, la communauté ou le compte, et le port UDP 161. |
| Commande IPMI en échec | Activez IPMI over LAN ; vérifiez `ipmitool`. |
| Non pris en charge | Ce profil ou protocole ne le permet pas. |
| Fail-safe verrouillé | Attendez le retour sous le seuil. |
