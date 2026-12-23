## À quoi sert ce module
Le **Serveur de fichiers SMB** crée un partage Windows (SMB 2/3) dont chaque dossier provient d'une source du gestionnaire de fichiers.

## Mise en route
1. Autorisez la source dans le gestionnaire de fichiers (**Partage de fichiers SMB**).
2. Ajoutez une instance : dossiers et comptes.
3. **Vérifier la configuration**, enregistrez, puis connectez un client à `\\serveur\partage`.

## Fonctionnalités
### État
Adresse, port, accès, connexions, dossiers et **Appliquer maintenant**.

### Activité
Connexions, octets lus et écrits, sessions invité.

### Authentifications
Journal des connexions acceptées, refusées et verrouillées.

### Widget
Connexions, trafic et échecs récents.

## Configuration
| Champ | Rôle |
| --- | --- |
| Port TCP, adresse d'écoute | 445 par défaut. |
| Nom du partage, nom du serveur, groupe de travail | `share`, `OLOGICOS`, `WORKGROUP`. |
| Accès | `guest`, `users` (comptes locaux) ou `ologicos`. |
| Écriture des invités | Désactivée. |
| Signature SMB | `required` ou `enabled`. |
| Points de montage | Source, sous-dossier, droits, comptes, dossier par utilisateur. |
| Limites et adresses | Connexions, taille de fichier, IP/CIDR. |

Avec les comptes OlogicOS, chaque utilisateur définit un mot de passe SMB propre, différent du mot de passe du portail.

## Dépannage
| Message | Que faire |
| --- | --- |
| Windows refuse l'accès invité | Utilisez des comptes. |
| Port déjà utilisé ou refusé | Un autre service occupe 445. |
| Source non partageable | Relevez le réglage de la source. |
| Aucun mot de passe SMB | L'utilisateur doit le définir. |
