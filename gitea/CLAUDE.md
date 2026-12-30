# gitea

Calqué sur `github` (file sérielle par instance, audit) avec une cible configurable. 1 instance = 1 serveur + 1 jeton.

- **Cible** : `baseUrl` de l'instance + `api/v1/` (`client.js#baseUrlOf`) ; chemins et redirections bornés à ce préfixe. Le jeton enregistré n'est jamais envoyé vers une autre adresse (`test-connection`). TLS vérifié par défaut.
- **Pagination** par `page`/`limit` (jamais l'URL du `Link`, qui suit `ROOT_URL`).
- **Versions** (`client.js#featuresOf`) : runs ≥ 1.25, relance ≥ 1.26, annulation ≥ 1.28 (absente en 1.27, présente en 29). Sinon `UNSUPPORTED`.
- **Spécificités d'API** : fusion `POST …/merge {do}` ; labels par identifiant ; protection `branch_protections` (`PATCH` partiel) ; collaborateurs `read|write|admin` (niveau lu un par un) ; secrets en clair (`{data}`) ; webhook `type: gitea`.
- **Périmètre** : `validate.js#scopedRepo`. Droits : comme `github`.
- **Déploiement** : recette `deploy` (Docker, image à tag fixe : à mettre à jour avec les versions de Gitea). Après un changement : `npm run catalog` à la racine.
- **Tests** : `test/gitea.test.js` (faux serveur), `ui/gitea.test.tsx`. Non essayé sur un serveur réel à la création.
