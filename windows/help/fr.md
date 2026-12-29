## À quoi sert ce module
**Windows** supervise sans agent des serveurs et postes Windows, par WinRM HTTPS (avec JEA) ou OpenSSH.

## Mise en route
1. Générez le script de préparation WinRM HTTPS + JEA et exécutez-le sur l'hôte.
2. Autorisez le port 5986 au pare-feu.
3. Ajoutez une instance, puis **Tester la connexion**.

Après une mise à jour du module, réexécutez le script de préparation sur les hôtes en WinRM : les nouveaux onglets en ont besoin. En SSH, le compte doit être administrateur.

## Fonctionnalités
### Services Windows
Filtrer, démarrer, redémarrer, arrêter (services protégés exclus).

### Tâches planifiées
État, dernier résultat et prochaine exécution des tâches (hors tâches Microsoft). Lancer, arrêter, activer, désactiver. Une tâche en échec déclenche une alerte. Relevé toutes les 15 minutes.

### Sécurité
Defender, pare-feu, BitLocker, administrateurs locaux et échecs de connexion sur 24 h (lecture seule). Alerte si Defender est inactif, ses signatures ont plus de 7 jours ou un profil de pare-feu est désactivé. Relevé toutes les heures.

### Processus et sessions
Tous les processus (arrêt forcé, processus système protégés) et les sessions ouvertes, console ou Bureau à distance : déconnecter ou fermer. Lecture à la demande. Une session sans bureau ni interpréteur de commandes n'est pas listée.

### Santé et certificats
Disques physiques (état, usure, température, erreurs) et certificats du magasin de l'ordinateur. Alerte pour un disque qui n'est pas sain et pour un certificat qui expire dans moins de 30 jours (seuil réglable). Relevé toutes les 6 heures.

### Hyper-V
Sur un hôte Hyper-V, l'onglet liste les machines virtuelles : démarrer, arrêter, couper, créer un point de contrôle. Ni suppression ni restauration. Les machines indiquées dans « Machines virtuelles à surveiller » déclenchent une alerte si elles ne tournent pas. Relevé toutes les 2 minutes.

### Observateur d'événements
Erreurs critiques des dernières 24 h.

### Performance & processus
Historique CPU et RAM, processus les plus gourmands.

### Mises à jour Windows
Rechercher, installer, redémarrer.

### Widget
CPU, RAM, disques, services arrêtés, mises à jour et redémarrage requis.

L'installation et le redémarrage interrompent les services de l'hôte.

## Configuration
| Champ | Rôle |
| --- | --- |
| Hôte, transport | `winrm` (défaut) ou `ssh`. |
| Port WinRM, HTTPS, certificat | 5986 ; empreinte recommandée. |
| Authentification WinRM | `negotiate` ou `ntlm` (Kerberos pas encore). |
| Point de terminaison PowerShell (JEA) | `OlogicOS-Monitoring`. |
| Port SSH, empreinte | Transport SSH. |
| Utilisateur, mot de passe ou clé privée | Compte. |
| Services critiques, alerte services automatiques | Surveillance. |
| Collecte (s), recherche des mises à jour (h) | 60 et 6 (0 = désactivée). |

Un hôte injoignable est affiché **Hors ligne** avec la date de la dernière donnée reçue ; l'alerte part après trois échecs.

## Dépannage
| Message | Que faire |
| --- | --- |
| Commande refusée par l'hôte | Vérifiez la configuration JEA. |
| Fonction absente sur l'hôte | Réexécutez le script de préparation. |
| Empreinte différente | Vérifiez l'hôte. |
| Résultat indéterminé | L'installation a pu continuer ; relancez une recherche. |

### Extinction (MCP)
L'outil `windows_shutdown_host` éteint l'hôte (administrateurs, validation humaine). En WinRM/JEA, **régénérez et réexécutez le script JEA** pour autoriser `Stop-OlogicComputer`.
