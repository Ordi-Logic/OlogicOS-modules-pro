## À quoi sert ce module
Le **Serveur TFTP** expose une source du gestionnaire de fichiers pour le boot réseau PXE/iPXE, avec des modèles prêts à déployer et l'aide à la configuration DHCP.

## Mise en route
1. Créez une instance et choisissez la source (écriture permise pour déployer des modèles).
2. Onglet **Modèles** : déployez netboot.xyz par exemple.
3. Onglet **DHCP** : reportez les options 66 et 67 sur votre serveur DHCP.

## Fonctionnalités
### Serveur
Écoute, source, mode, transferts et **Appliquer maintenant**.

### Modèles
netboot.xyz, iPXE, pxelinux, GRUB, WinPE ; certains binaires sont à déposer vous-même.

### DHCP
Options et exemples ISC, dnsmasq, Windows, OPNsense, pfSense, MikroTik.

### Journal
Fichiers demandés et résultat.

### Widget
Transferts, refus et erreurs.

## Configuration
| Champ | Rôle |
| --- | --- |
| Port UDP, adresse d'écoute | 69. |
| Source, dossier racine | Fichiers exposés. |
| Lecture seule | Activée (recommandé). |
| Adresse annoncée, URL HTTP de base | Pour le DHCP et les menus. |
| Adresses autorisées et refusées | À renseigner. |
| Bloc, fenêtre, délai, retransmissions | 1468, 1, 3 s, 5. |
| Transferts, taille reçue | 32, 4 par IP, 512 Mo. |

TFTP n'a aucune authentification : n'exposez jamais ce port sur Internet. Secure Boot exige des binaires signés.

## Dépannage
- **Le client ne démarre pas** : vérifiez DHCP, relais et pare-feu UDP (ports éphémères compris).
- **Boucle iPXE** : appliquez la règle « client iPXE ».
- **Source en lecture seule** : relevez son plafond.
- **Port refusé ou occupé** : changez-le ou libérez-le.
