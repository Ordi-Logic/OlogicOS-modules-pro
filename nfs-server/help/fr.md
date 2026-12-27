## À quoi sert ce module
Le **Serveur de fichiers NFS** (NFSv3, sans démon externe) exporte des dossiers issus des sources du gestionnaire de fichiers. Il peut être délégué à un satellite.

## Mise en route
1. Autorisez la source dans le gestionnaire de fichiers (plafond **Serveurs de fichiers**).
2. Ajoutez une instance avec au moins un export et les adresses autorisées.
3. **Vérifier la configuration**, enregistrez, puis montez l'export depuis un client.

## Fonctionnalités
### État
Écoute, portmapper, mode d'identification, connexions et **Appliquer maintenant**.

### Exports
Chemins et exemple de commande de montage.

### Identification
Correspondance uid/gid vers des comptes OlogicOS (administrateurs).

### Activité
Connexions, octets lus et écrits, refus sur 1 h à 30 j.

### Accès
Journal des accès autorisés et refusés.

### Widget
Exports, connexions et refus récents.

## Configuration
| Champ | Rôle |
| --- | --- |
| Port TCP, portmapper, adresse d'écoute | 2049, 0 (désactivé ; 111 standard), `0.0.0.0`. |
| Identification | `guest` (anonyme) ou `idmap` (comptes OlogicOS). |
| Écrasement des identités | `root` (défaut), `all` ou `none`. |
| Exports | Nom, source, dossier racine, droit, IP, comptes, sous-dossier par compte. |
| Adresses autorisées et refusées | Filtrage IP/CIDR. |
| Limites | Connexions, connexions par minute, taille de fichier. |

NFSv3 ne prouve pas l'identité d'un client : la vraie barrière est l'adresse IP autorisée.

## Dépannage
| Message | Que faire |
| --- | --- |
| Source non partageable | Relevez le plafond de la source. |
| Source en lecture seule | Retirez l'écriture de l'export. |
| Port déjà utilisé | Choisissez-en un autre. |
| Aucune correspondance | Ajoutez une ligne uid ou acceptez les anonymes. |
- Le badge « Données datant de … » indique que l'actualisation échoue : l'onglet État affiche les dernières données reçues jusqu'au retour du service.
