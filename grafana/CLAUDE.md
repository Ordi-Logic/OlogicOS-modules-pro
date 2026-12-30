# Module `grafana`

Gestion d'une installation Grafana par son API HTTP (`ctx.connectors.rest` seulement).

- `backend/client.js` : jeton de compte de service (Bearer, borné à une organisation) ; `api.admin.*` = authentification basic facultative, pour `/api/admin/*`, `/api/orgs`, `/api/users`, installation de greffons.
- `actions.js` / `read.js` sont partagés par `routes.js` et `mcp.js` : toute validation d'argument s'y fait. Aucune lecture ne rend de secret ; la valeur d'un jeton créé ne sort que par la route `POST …/tokens` (jamais MCP).
- `server.js` : association à `docker-manager` / `linux-host-monitor` par leurs outils MCP (`ctx.mcp.callTool`) avec l'identité de l'appelant, sans import ni accès direct.
- Secrets de source de données : transmis à Grafana, jamais stockés ; changement d'adresse = secret à ressaisir.
- Test : `node --test modules-pro/grafana/test/grafana.test.js` (faux serveur Grafana) et `ui/grafana.test.tsx`.
