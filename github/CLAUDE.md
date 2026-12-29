# github

Calqué sur `cloudflare` (API SaaS à cible fixe, file sérielle par instance, audit). 1 instance = 1 jeton (PAT fine-grained avec `owner`, ou classic avec `owner` vide).

- **Cible fixe** `https://api.github.com/` (`client.js`, pas de GitHub Enterprise Server). GET conditionnels (ETag : un 304 ne consomme pas le quota), pagination par `Link`, blocage jusqu'à la réinitialisation après `RATE_LIMIT`.
- **Périmètre** : toute lecture ou écriture passe par `validate.js#scopedRepo` (`owner` + filtre `repos`).
- **Secrets** : jamais la valeur d'une alerte secret scanning (`hide_secret=true` + liste blanche), ni d'un secret Actions ou de webhook dans l'audit et les événements (URL de webhook réduite à l'hôte).
- **Droits** : actions courantes admin/operator ; administration = rôle admin (`adminOnly`) **et** `allowAdministration` (`actions.js#assertAdminEnabled`). Valeurs de secrets via `approvalSecrets`.
- **Protection de branche** : l'API remplace tout ; `setProtection` relit et reconduit les réglages non exposés.
- **Collecte** (`collect.js`) : lots de 40 dépôts par tick de 30 s, les plus anciens d'abord ; sécurité toutes les 15 min ; réserve de 500 requêtes pour les actions ; premier passage muet (mémoire seulement : muet aussi après un redémarrage).
- **Tests** : `test/github.test.js`, `ui/github.test.tsx`.
