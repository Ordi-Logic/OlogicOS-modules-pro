## À quoi sert ce module
Suivre et gérer une installation Grafana existante : santé, tableaux de bord, alertes, sources de données, comptes et greffons.

## Mise en route
1. Dans Grafana, ouvrez **Administration → Utilisateurs et accès → Comptes de service**, créez un compte avec le rôle `Admin`, puis ajoutez un jeton. Un rôle plus faible limite les fonctions disponibles.
2. Ajoutez une instance avec l'**Adresse de Grafana** et le **Jeton de compte de service**, puis **Tester la connexion**.
3. Facultatif : renseignez l'**Administrateur serveur** (identifiant et mot de passe). Grafana l'exige pour les comptes du serveur, les organisations et l'installation de greffons.

Un jeton de compte de service est limité à une organisation. Pour en suivre plusieurs, créez une instance par organisation.

## Fonctionnalités
### Aperçu
Version, organisation, état de la base, compteurs, alertes en cours et test des sources de données.

### Tableaux de bord
Recherche et filtre par dossier, ouverture dans Grafana, **Exporter** un tableau ou **Tout exporter** (500 tableaux et 8 Mo au plus), **Importer** un fichier JSON, **Supprimer**. Un fichier qui contient des variables `__inputs` s'importe depuis Grafana.

### Alertes
Règles d'alerte (mise en pause, reprise, suppression), **Silences** (création, levée) et points de contact (nom et type seulement). Les règles provisionnées par fichier ne sont pas modifiables. La création de règles se fait dans Grafana.

### Administration
Réservée au rôle `admin` d'OlogicOS : sources de données, utilisateurs, comptes de service, organisations, greffons. Attention : **Retirer** un membre dont c'est la seule organisation supprime son compte (comportement de Grafana). La valeur d'un nouveau jeton n'est affichée qu'une fois. Changer l'adresse d'une source de données demande de ressaisir son secret. L'installation de greffons doit aussi être autorisée par Grafana.

### Serveur
Association facultative avec le conteneur (module Docker) ou le service Linux (module Hôtes Linux) qui héberge Grafana : état, journaux, redémarrage, et pour un conteneur démarrage et arrêt. Vos droits sur ces modules s'appliquent. Les mises à jour du paquet ou de l'image se font dans ces modules.

### Widget
État, version, alertes actives et sources en panne. Avec plusieurs instances, une ligne par instance.

## Configuration
- **Accepter un certificat auto-signé** : activé par défaut.
- **Intervalle de collecte** : 15 à 3600 secondes (60 par défaut).

## Dépannage
- *Jeton ou mot de passe refusé* : le jeton a expiré ou le compte de service est désactivé.
- *Droits Grafana insuffisants* : donnez le rôle `Admin` au compte de service.
- *Réponse inattendue* : vérifiez l'adresse, avec le sous-chemin si Grafana est publié sous un préfixe.
- *Source non testable* : ce type de source ne propose pas de test dans Grafana.
