# nodejs-pm2 (Pro) — applications Node.js gérées par PM2

Référence : `docs/modules/nodejs-pm2.md`.

- **Machine référencée** (`hostKind` + `hostRef`, `backend/hosts.js`) : jamais d'identifiants dans l'instance. Permissions `ssh:federate` / `docker:federate`.
- **Point d'exécution unique** (`backend/runner.js`) : SSH (natif, ou `docker exec`), ou `exec` du connecteur Docker pour un hôte Docker déclaré. Tout argument injecté dans un script passe par `q()` **et** une liste blanche (`validate.js`).
- **Montage** (`backend/files.js`, permission `storage:mount`) : pilote du gestionnaire de fichiers exécuté sur la cible, confiné à `current`, liens non suivis, `.env*`/`node_modules` cachés. Opt-in par projet (`projects.mounted`), la référence porte l'`uid`.
- **Modèles** (`backend/templates.js`) : création sans archive, même enchaînement que le déploiement.
- **GitHub** (`backend/github.js`, `sources.js`, `source-store.js`) : le serveur télécharge le ZIP du commit puis suit `deploy()` ; rien n'est écrit sur la cible avant la validation Node.js. Jeton scellé par projet (collection `sources`), envoyé à `api.github.com` seulement, jamais repris pour un autre dépôt ni saisi par MCP.
- **Exposition** (`backend/expose.js`) : une entrée `dynamic` par projet ; la base garde `{ app, uid, port }`, `uid` renouvelé après suppression.
- **Secrets** : contenu du `.env`, archives et mots de passe passent par `stdin`, jamais sur la ligne de commande, en base ou dans un événement. `pm2 jlist` n'est lu qu'à travers `backend/remote.js` (liste blanche de champs).
- **Source de vérité sur la cible** : `<baseDir>/<app>/{app.json, releases/, shared/.env, current, ecosystem.config.cjs}`. La base ne garde que le résumé des opérations et la liste `{ app, uid, port }`.
- `reload` n'applique pas un changement de lancement : `signature()` (`ecosystem.js`) décide entre `startOrReload` et `delete` + `start`.
- Tests : `modules-pro/nodejs-pm2/test/nodejs-pm2.test.js` (connecteur SSH simulé) et `core/backend/src/connectors/docker-exec.test.js` (faux dockerode).
- **Préparation automatique** (`backend/setup.js`) : job et `POST host/ensure`, une tentative par signature de configuration, pas de relance seule après échec.
