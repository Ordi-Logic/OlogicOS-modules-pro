## À quoi sert ce module
Le **Serveur SFTP** partage en SFTP des dossiers issus des sources du gestionnaire de fichiers, avec mot de passe ou clé SSH.

## Mise en route
1. Autorisez le partage de la source dans le gestionnaire de fichiers.
2. Ajoutez une instance : montages et comptes.
3. **Vérifier la configuration**, enregistrez, puis connectez un client et contrôlez l'empreinte affichée dans **État**.

## Fonctionnalités
### État
Écoute, comptes, montages, empreinte de la clé d'hôte, **Appliquer maintenant** et **Régénérer la clé d'hôte**.

### Activité
Connexions, octets lus et écrits, authentifications.

### Authentifications
Journal avec la raison de chaque refus.

### Widget
Connexions, trafic et échecs récents.

## Configuration
| Champ | Rôle |
| --- | --- |
| Port TCP, adresse, message d'accueil | 2222 par défaut. |
| Comptes | `users` (locaux) ou `ologicos`. |
| Méthodes | Mot de passe, clé SSH ou les deux. |
| Comptes avec 2FA | Refusés sauf autorisation (second facteur ignoré). |
| Comptes, clés publiques, comptes et groupes OlogicOS | Accès. |
| Racine et points de montage | Source, sous-dossier, droits, comptes, dossier par utilisateur. |
| Limites | Connexions, inactivité 300 s, fichier 4096 Mo. |
| Adresses autorisées et refusées | Filtrage IP/CIDR. |
| Clé d'hôte | Générée ou prise dans le coffre-fort. |

Il n'y a pas d'accès anonyme, ni de shell : SFTP seulement.

## Dépannage
| Message | Que faire |
| --- | --- |
| Verrouillé | Trop d'échecs ; attendez. |
| Clé SSH inconnue | Ajoutez la clé publique au compte. |
| Port déjà utilisé ou refusé | Choisissez-en un autre. |
| Source non partageable | Relevez le plafond de la source. |
