## À quoi sert ce module
**Équipements réseau** supervise et administre des switches et routeurs (Cisco IOS, Cisco Small Business, TP-Link Omada, SNMP générique) à partir de profils matériels.

## Mise en route
1. Activez SNMP, et SSH pour les actions.
2. Ajoutez une instance, choisissez le **Modèle matériel** et les protocoles.
3. **Tester la connexion** : SNMP et CLI sont vérifiés séparément.

## Fonctionnalités
### Façade & ports
État des ports ; activer, désactiver, changer de VLAN, cycle PoE.

### Routage, WAN & tunnels
Interfaces L3, routes, tunnels et NAT.

### VLANs & table MAC
VLAN et recherche d'adresses MAC.

### Serveur DHCP & baux
Pools, baux, réservation statique, libération et conflits.

### Voisins LLDP / CDP
Équipements voisins et liens montants.

### Configuration & sauvegarde
Running-config (secrets masqués) et **Write Memory**.

### Gestionnaire de modèles
Voir, cloner et adapter les profils : ports, commandes et OID.

### Widget
Ports actifs, WAN, tunnels, DHCP et alertes.

Les actions exigent un compte opérateur ou administrateur et un accès CLI.

## Configuration
| Champ | Rôle |
| --- | --- |
| Protocoles | `ssh+snmp` (défaut), `snmp-only` (lecture seule) ou `telnet+snmp` (en clair). |
| Utilisateur, mot de passe, mot de passe enable | Accès CLI. |
| Empreinte de la clé d'hôte | Recommandée. |
| SNMP : version, port, communauté ou v3 | Collecte. |
| Intervalle SNMP (s) | 30. État des ports, débits, CPU, mémoire, tunnels. |
| Intervalle SSH/Telnet (s) | 300. Configuration : VLAN, MAC, routes, NAT, DHCP, voisins, PoE. Un changement fait hors d'OlogicOS peut apparaître avec ce délai ; l'actualisation manuelle et les actions relisent tout de suite. Sans SNMP, l'état des ports et le PoE sont lus à l'intervalle SNMP. |

## Dépannage
| Message | Que faire |
| --- | --- |
| Collecte partielle | La section et l'étape en échec sont indiquées. |
| Mot de passe enable refusé | Corrigez-le. |
| Clé d'hôte SSH différente | Vérifiez l'équipement. |
| Action non prise en charge | Vérifiez les capacités du modèle. |

Ne désactivez pas le port qui vous relie à l'équipement.
