## À quoi sert ce module
**Bastion SSH** est un terminal SSH dans OlogicOS : cibles des autres modules, hôtes autonomes, sessions ad hoc, audit et snippets.

## Mise en route
1. Ajoutez un hôte, ou utilisez les cibles déjà déclarées par vos modules.
2. Vérifiez et épinglez l'empreinte de la clé d'hôte.
3. Double-cliquez sur une machine pour ouvrir un terminal.

## Fonctionnalités
### Répertoire des cibles
Groupes, filtre, favoris et **Connexion rapide** (`utilisateur@hôte:port`).

### Terminal
Onglets, disposition 1, 1×2 ou 2×2, recherche, reconnexion et **Diffusion** de la saisie vers plusieurs onglets.

Sur téléphone, le répertoire des cibles recouvre le terminal (bouton « Cibles »), un seul terminal est affiché à la fois et le panneau des snippets est fermé par défaut.

### Snippets et historique
Commandes prêtes par environnement (insérer ou exécuter) et transcripts des sessions.

### Widget
Sessions ouvertes et connexion rapide.

L'accès est réservé aux administrateurs et opérateurs. La diffusion envoie votre frappe à toutes les cibles cochées.

## Configuration
| Champ | Rôle |
| --- | --- |
| Nom, groupe, environnement, type de système | Classement ; `linux`, `cisco-ios`, `cisco-aireos`, `freebsd`. |
| Adresse, port, utilisateur | Connexion. |
| Authentification | Clé privée (défaut) ou mot de passe. |
| Empreinte de la clé d'hôte | Recommandée : sans elle, la clé n'est pas vérifiée. |
| Keep-alive (s) | 30. |
| Enregistrer le transcript | Activé (audit). |

## Dépannage
| Message | Que faire |
| --- | --- |
| Empreinte différente | Vérifiez la machine avant de continuer. |
| Cible sans identifiants exploitables | Complétez l'instance du module source. |
| Trop de sessions | Fermez des onglets. |
| Satellite hors ligne | Rétablissez-le. |
