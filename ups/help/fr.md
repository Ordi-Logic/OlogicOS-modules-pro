## À quoi sert ce module
**Onduleur** surveille vos onduleurs, éteint vos machines dans le bon ordre pendant une coupure, puis les rallume au retour du courant.

## Mise en route
1. Ajoutez une instance : **NUT** (serveur Network UPS Tools, port 3493, lecture sans mot de passe) ou **SNMP** (carte réseau compatible UPS-MIB, RFC 1628). L'adresse est une IPv4 privée.
2. Vérifiez l'état et l'autonomie dans la fenêtre.
3. Construisez le **plan d'arrêt**, **simulez-le**, puis **armez-le** (administrateur).

## Plan d'arrêt
- Les étapes s'exécutent dans l'ordre ; les machines d'une même étape en parallèle. Ordre conseillé : VM et conteneurs, serveurs de stockage, hôtes, et **en dernier la machine qui héberge OlogicOS**.
- Déclencheurs : durée sur batterie, autonomie restante, charge restante, ou batterie faible.
- Choisir une machine dans la **découverte réseau** permet de vérifier qu'elle est éteinte et de la rallumer. Sans ce choix, l'étape attend son délai et la machine n'est pas rallumée.
- **Désarmé** (par défaut) : une coupure journalise la séquence sans rien éteindre. **Armé** : la séquence s'exécute sans confirmation, avec les droits de la personne qui a armé. Toute modification désarme.
- Communication perdue sur secteur : alerte seulement. Perdue sur batterie : le compte à rebours continue.

## Rallumage
Au retour d'un courant stable et avec la charge minimale, les étapes sont reprises en ordre inverse : Wake-on-LAN pour les machines, démarrage par Proxmox pour les VM et conteneurs.

## À préparer
- Wake-on-LAN activé dans le BIOS et la carte réseau de chaque machine (testez-le avec **Réveiller** dans la découverte réseau).
- La machine qui héberge OlogicOS réglée sur « rallumer après une coupure » dans son BIOS.
- Avec Docker en réseau ponté, le paquet de réveil n'atteint pas le réseau local : utilisez `network_mode: host`.
- Droits d'extinction : `Sys.PowerMgmt` (jeton Proxmox), sudo (Linux), script JEA régénéré (Windows en WinRM).

## Limites
Module exécuté par le maître (pas par un satellite). SNMP : MIB standard seulement. Une batterie usée tient moins longtemps qu'annoncé : gardez des délais prudents.
