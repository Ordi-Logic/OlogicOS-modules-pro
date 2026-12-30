## À quoi sert ce module
**Cisco Mobility Express** supervise et administre un contrôleur Wi-Fi AireOS, ses points d'accès, ses SSID et ses clients.

## Mise en route
1. Activez SSH sur le contrôleur.
2. Ajoutez une instance : adresse de gestion, utilisateur, mot de passe, et de préférence l'empreinte de la clé SSH.
3. **Tester la connexion** : version, AP maître et nombre d'AP s'affichent.

## Fonctionnalités
### Points d'accès
État, radios 2,4 et 5 GHz, clients, clignotement de la LED, redémarrage, réglages radio (puissance, canal, RRM).

### Clients Wi-Fi
Recherche et filtres ; signal, SNR, protocole ; **Déauthentifier** un client.

### SSID & radios
Activer ou désactiver un SSID (les clients sont déconnectés).

### Console & diagnostics
Informations système et run-config, secrets masqués.

Les modifications restent volatiles : utilisez **Sauvegarder la config** pour les conserver après un redémarrage du contrôleur.

### Widget
AP en ligne, clients, répartition par bande et alertes.

## Configuration
| Champ | Rôle |
| --- | --- |
| IP / hôte de gestion, Port SSH | Accès au contrôleur. |
| Empreinte de la clé d'hôte | Recommandée. |
| Nom d'utilisateur, Mot de passe | Compte d'administration. |
| Activer SNMP, version, port, communauté ou clés v3 | Facultatif : compteurs CPU et mémoire seulement. |
| Intervalle de collecte (s) | 30. État des bornes, clients, WLAN, CPU et mémoire. |
| Intervalle SSH, configuration (s) | 300. Modèle et uptime détaillés des bornes, sécurité et VLAN des WLAN. Relu plus tôt si la liste des bornes change, après une action ou une actualisation manuelle. |

## Dépannage
- **Clé d'hôte SSH différente** : vérifiez qu'il s'agit du bon équipement.
- **Commande rejetée** : version d'AireOS non compatible ou droits insuffisants.
- **Confirmation requise pour l'AP maître** : son redémarrage interrompt le contrôleur.
- **Aucune donnée** : patientez un cycle de collecte.
