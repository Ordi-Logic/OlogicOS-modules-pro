## À quoi sert ce module
Le **Bouclier** recoupe les données de sécurité des autres modules : chemins d'attaque, risques classés et corrections que vous approuvez une à une.

## Mise en route
1. Configurez des sources : Scanner réseau, OPNsense, Cloudflare, Docker, Linux, Windows, Proxmox VE.
2. Ajoutez l'instance du Bouclier (une seule).
3. **Ouvrir le Bouclier**, puis **Collecter maintenant**.

## Fonctionnalités
### Chemins d'attaque
Un point d'entrée, l'hôte atteint et ses faiblesses. **Accessible depuis Internet** : règle WAN ou redirection de port (OPNsense 26.1+) vers cet hôte, ou service publié ayant un enregistrement DNS Cloudflare du même sous-domaine. **Exposition possible** : service publié sans preuve DNS.

Les chemins sont repliés : cliquez sur un titre pour l'ouvrir. Un chemin liste le port d'entrée, sa redirection ou sa règle, et les faiblesses de la machine (mises à jour, redémarrage…). Les autres ports ouverts de cette machine figurent seulement dans **Constats**.

### Constats
Ports à risque, mises à jour en attente, certificats, règles de pare-feu ouvertes, redirections de ports, TLS faible, protections Windows désactivées, équipements non approuvés.

**Corriger** (administrateur) affiche la cible, l'effet et l'outil exact avant exécution. Le constat n'est déclaré corrigé que si la collecte suivante ne le retrouve plus. Une seule correction à la fois, jamais automatique.

### Risques acceptés
**Accepter** (administrateur) masque un constat normal sur votre réseau (partage de fichiers SMB, VNC…) : il sort des listes, des chemins d'attaque, du score et des alertes, pour tous les utilisateurs. Pour un port à risque, choisissez **Cette machine** ou **toutes les machines**. L'onglet **Acceptés** les liste, avec un bouton **Rétablir**.

Garde-fou : un port accepté réapparaît s'il est l'entrée d'un chemin **accessible depuis Internet**. Un constat devenu plus grave réapparaît aussi.

### Historique
Évolution du score.

### Widget
Score et nombre de constats par gravité.

## Configuration
| Champ | Rôle |
| --- | --- |
| Intervalle de collecte (minutes) | 15. |

## Ce que le Bouclier ne voit pas
- Les vulnérabilités connues (CVE) et les comptes sans 2FA.
- Les redirections de ports (NAT) d'OPNsense antérieur à 26.1, ou sans le droit d'API « Firewall: NAT: Destination NAT » : un avertissement le signale.
- Les redirections et règles d'un WAN secondaire (seule l'interface `wan` est examinée).
- Les certificats hors OPNsense (ACME).
- Les modules hébergés sur un satellite peuvent apparaître comme non lus.

Un score élevé signifie « rien trouvé dans ce qui a été lu », pas « réseau sûr ».

## Dépannage
- **Score « — »** : aucune source n'a encore répondu.
- **Sources non lues** : ouvrez le module concerné et vérifiez la connexion.
- **Correction refusée** : le message indique la raison (droits, ou machine protégée par les Mises à jour encadrées).
