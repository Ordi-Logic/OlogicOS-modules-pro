## À quoi sert ce module
**VMware ESXi** supervise et administre vos hôtes ESXi, autonomes ou gérés par vCenter : hôtes, machines virtuelles, datastores, réseau standard et tâches.

## Mise en route
1. Préparez un compte vSphere. Le rôle **Lecture seule** suffit pour superviser ; les actions demandent le rôle **Administrateur** ou un rôle équivalent.
2. Ajoutez une instance : adresse de l'hôte ESXi ou du vCenter, **Utilisateur** et **Mot de passe**.
3. **Tester la connexion** : version, nombre d'hôtes et de VM s'affichent.
4. Licence ESXi gratuite : ajoutez l'**Accès SSH (licence ESXi gratuite)** et démarrez le service SSH sur l'hôte.

## Fonctionnalités
### Vue d'ensemble
Version, licence, puis pour chaque hôte : connexion, mode maintenance, CPU, mémoire, durée d'activité et capteurs matériels. Les alertes actives sont listées en tête.

### Machines virtuelles
Recherche et filtre par hôte. **Démarrer**, **Éteindre**, **Redémarrer** (VMware Tools requis), **Suspendre**, **Réinitialiser**, **Forcer l'arrêt**.

### Créer une VM
**Créer une VM** : hôte, datastore, réseau, système invité, firmware BIOS ou UEFI, vCPU, mémoire, disque, contrôleur SCSI et image ISO. Pour installer Windows sans pilotes VMware, gardez **LSI Logic SAS** et la carte `e1000e`.

### Modifier une VM
La fiche d'une machine permet de changer vCPU, mémoire et notes, d'ajouter, agrandir, détacher ou supprimer des disques, de gérer les cartes réseau, le lecteur CD/DVD et les snapshots. **Supprimer la machine** est réservé aux administrateurs, sur une VM éteinte.

### Stockage et tâches
Occupation des datastores, **Envoyer une image ISO** (rangée dans le dossier `iso`, sans écraser de fichier) et tâches récentes.

### Hôtes
Maintenance, redémarrage et arrêt (hôte en maintenance, nom à retaper), vSwitch et port groups, détection du stockage, services, NTP et démarrage automatique des VM. Le réseau qui porte une interface VMkernel est protégé.

## Configuration
**Intervalle de collecte** et **Seuil d'alerte d'utilisation** se règlent par instance.

## Dépannage
- **Aucun hôte visible** : le compte n'a pas de rôle sur l'inventaire.
- **La licence ESXi interdit cette action** ou **ajoutez un accès SSH** : licence gratuite, l'API est en lecture seule.
- Avec la licence gratuite, la modification d'une VM passe par son fichier `.vmx` : la VM doit être éteinte. Certaines actions ne sont pas disponibles.
- **La clé d'hôte SSH a changé** : vérifiez qu'il s'agit bien du même hôte (réinstallation), puis faites oublier l'ancienne clé par un administrateur.
- Non pris en charge : console des VM, clonage, modèles, migration, switchs distribués, création de datastores et mises à jour d'ESXi.
