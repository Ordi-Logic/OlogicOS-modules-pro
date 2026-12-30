// Routes sous /api/modules/grafana. Lecture : tout rôle ; modifications : admin/operator ; administration : admin.
import { createClient, baseUrlOf, GrafanaError } from './client.js';
import { collect } from './collect.js';
import { loadLatest, audit } from './state.js';
import * as R from './read.js';
import * as A from './actions.js';
import * as S from './server.js';

const MASK = '********';
const str = (max = 255) => ({ type: 'string', maxLength: max });
const BAD = ['invalid_input', 'invalid_target', 'invalid_request', 'inputs_unsupported', 'unsupported_action'];
const NOT_FOUND = ['NOT_FOUND', 'TARGET_NOT_FOUND', 'CONTAINER_NOT_FOUND'];
const CONFLICT = ['CONFLICT', 'provisioned', 'secret_required', 'self', 'ADMIN_REQUIRED', 'NOT_LINKED', 'TARGET_UNAVAILABLE'];

// Code seulement, jamais le message distant ni de secret. Pas de 401 (il fermerait la session du portail).
export function toHttp(e) {
  if (!(e instanceof GrafanaError)) return e;
  const statusCode = BAD.includes(e.code) ? 400 : NOT_FOUND.includes(e.code) ? 404 : CONFLICT.includes(e.code) ? 409 : e.code === 'FORBIDDEN' ? 403 : 502;
  return Object.assign(new Error(e.code), { statusCode });
}

export const principalOf = (req) => {
  const u = req.currentUser ?? {};
  const modules = u.role === 'admin' || u.allowedModules === '*' || u.allowedModules === undefined ? ['*'] : u.allowedModules;
  return { actor: u.username ?? 'user', userId: String(u._id ?? u.id ?? ''), role: u.role, modules };
};

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = router.requireRole('admin', 'operator');
  const adm = router.requireRole('admin');

  /** getInstance d'abord : 404 si l'instance n'appartient pas au module. */
  const route = (method, path, guard, handler, extra = {}) => {
    router[method](`/instances/:id${path}`, { ...(guard ? { preHandler: guard } : {}), ...extra }, async (req, reply) => {
      const inst = await getInstance(req.params.id);
      try { return await handler(inst, req, reply); } catch (e) { throw toHttp(e); }
    });
  };
  const args = (req) => { const { id: _id, ...p } = req.params; return { ...req.query, ...req.body, ...p }; };
  const read = (path, key, fn, guard) => route('get', path, guard, async (inst, req) => ({ [key]: await fn(createClient(inst.config, ctx), args(req)) }));
  /** Écriture auditée ; la cible auditée est un identifiant, jamais un secret. */
  const write = (method, path, guard, name, fn, extra) => route(method, path, guard, async (inst, req) => {
    const a = args(req);
    const target = a.uid ?? a.pluginId ?? a.silenceId ?? a.userId ?? a.accountId ?? a.orgId ?? a.login ?? a.name ?? '';
    const user = principalOf(req);
    try {
      const r = await fn(createClient(inst.config, ctx), a, user, inst);
      audit(ctx, inst, name, target, 'ok', user.userId);
      return r;
    } catch (e) { audit(ctx, inst, name, target, e.code ?? 'error', user.userId); throw e; }
  }, extra);

  // ── Aperçu ──────────────────────────────────────────────────────────────────
  route('get', '/latest', null, async (inst) => ({ snapshot: await loadLatest(ctx, inst.id) }));
  route('post', '/refresh', act, async (inst) => {
    if (!inst.enabled) throw Object.assign(new Error('DISABLED'), { statusCode: 409 });
    return { snapshot: await collect(inst, ctx, { force: true }) };
  });

  // ── Tableaux de bord ────────────────────────────────────────────────────────
  read('/folders', 'folders', (api) => R.folders(api));
  read('/dashboards', 'dashboards', (api, a) => R.searchDashboards(api, a));
  read('/dashboards/export', 'export', (api) => R.exportAll(api));
  read('/dashboards/:uid/export', 'export', (api, a) => R.exportDashboard(api, a));
  write('post', '/dashboards', act, 'dashboard.import', (api, a) => A.importDashboard(api, a), { bodyLimit: 5 * 1024 * 1024 });
  write('delete', '/dashboards/:uid', act, 'dashboard.delete', (api, a) => A.deleteDashboard(api, a));

  // ── Alerting ────────────────────────────────────────────────────────────────
  read('/alerts', 'alerts', (api) => R.alerts(api));
  read('/alert-rules', 'rules', (api) => R.alertRules(api));
  read('/silences', 'silences', (api) => R.silences(api));
  read('/contact-points', 'contactPoints', (api) => R.contactPoints(api));
  write('post', '/alert-rules/:uid/pause', act, 'rule.pause', (api, a) => A.pauseRule(api, a));
  write('delete', '/alert-rules/:uid', act, 'rule.delete', (api, a) => A.deleteRule(api, a));
  write('post', '/silences', act, 'silence.create', (api, a, user) => A.createSilence(api, a, { actor: user.actor }));
  write('delete', '/silences/:silenceId', act, 'silence.expire', (api, a) => A.expireSilence(api, a));

  // ── Sources de données (liste visible de tous ; modifications : admin) ──────
  read('/datasources', 'datasources', (api) => R.datasources(api));
  write('post', '/datasources', adm, 'datasource.create', (api, a) => A.createDatasource(api, a));
  write('put', '/datasources/:uid', adm, 'datasource.update', (api, a) => A.updateDatasource(api, a));
  write('delete', '/datasources/:uid', adm, 'datasource.delete', (api, a) => A.deleteDatasource(api, a));
  write('post', '/datasources/:uid/test', act, 'datasource.test', (api, a) => A.testDatasource(api, a));

  // ── Administration (admin) ──────────────────────────────────────────────────
  read('/users', 'users', (api) => R.users(api), adm);
  read('/server-users', 'users', (api) => R.serverUsers(api), adm);
  write('post', '/users', adm, 'user.create', (api, a) => A.createUser(api, a));
  write('post', '/org-users', adm, 'user.add', (api, a) => A.addOrgUser(api, a));
  write('patch', '/users/:userId/role', adm, 'user.role', (api, a) => A.setUserRole(api, a));
  write('post', '/users/:userId/disabled', adm, 'user.disabled', (api, a) => A.setUserDisabled(api, a));
  write('put', '/users/:userId/password', adm, 'user.password', (api, a) => A.setUserPassword(api, a));
  write('delete', '/org-users/:userId', adm, 'user.remove', (api, a) => A.removeOrgUser(api, a));
  write('delete', '/users/:userId', adm, 'user.delete', (api, a) => A.deleteUser(api, a));
  read('/orgs', 'orgs', (api) => R.orgs(api), adm);
  write('post', '/orgs', adm, 'org.create', (api, a) => A.createOrg(api, a));
  write('put', '/orgs/:orgId', adm, 'org.rename', (api, a) => A.renameOrg(api, a));
  write('delete', '/orgs/:orgId', adm, 'org.delete', (api, a) => A.deleteOrg(api, a));
  read('/service-accounts', 'accounts', (api) => R.serviceAccounts(api), adm);
  read('/service-accounts/:accountId/tokens', 'tokens', (api, a) => R.serviceAccountTokens(api, a), adm);
  write('post', '/service-accounts', adm, 'account.create', (api, a) => A.createServiceAccount(api, a));
  write('patch', '/service-accounts/:accountId', adm, 'account.update', (api, a) => A.updateServiceAccount(api, a));
  write('delete', '/service-accounts/:accountId', adm, 'account.delete', (api, a) => A.deleteServiceAccount(api, a));
  write('post', '/service-accounts/:accountId/tokens', adm, 'token.create', (api, a) => A.createToken(api, a));
  write('delete', '/service-accounts/:accountId/tokens/:tokenId', adm, 'token.delete', (api, a) => A.deleteToken(api, a));
  read('/plugins', 'plugins', (api) => R.plugins(api), adm);
  write('post', '/plugins/:pluginId/install', adm, 'plugin.install', (api, a) => A.installPlugin(api, a));
  write('post', '/plugins/:pluginId/uninstall', adm, 'plugin.uninstall', (api, a) => A.uninstallPlugin(api, a));

  // ── Serveur associé ─────────────────────────────────────────────────────────
  route('get', '/link', null, async (inst) => ({ link: await S.getLink(ctx, inst.id) }));
  route('put', '/link', act, async (inst, req) => {
    const link = await S.setLink(ctx, inst.id, req.body?.link ?? null, principalOf(req));
    audit(ctx, inst, 'server.link', link ? `${link.kind}:${link.name}` : 'none', 'ok', principalOf(req).userId);
    return { link };
  });
  route('get', '/server/status', act, (inst, req) => S.serverStatus(ctx, inst.id, principalOf(req)));
  route('get', '/server/logs', act, (inst, req) => S.serverLogs(ctx, inst.id, principalOf(req), req.query.lines));
  route('post', '/server/control', act, async (inst, req) => {
    const user = principalOf(req);
    const action = String(req.body?.action ?? '').slice(0, 20);
    try {
      const r = await S.serverControl(ctx, inst.id, user, action);
      audit(ctx, inst, `server.${action}`, r.target, 'ok', user.userId);
      return r;
    } catch (e) { audit(ctx, inst, `server.${action}`, 'server', e.code ?? 'error', user.userId); throw e; }
  });

  // ── Test de connexion (admin : fait contacter un hôte saisi au serveur) ─────
  router.post('/test-connection', {
    preHandler: adm,
    schema: { body: { type: 'object', required: ['baseUrl'], additionalProperties: false, properties: {
      instanceId: str(64), baseUrl: str(2048), apiToken: str(512), adminUser: str(190), adminPassword: str(256), ignoreSslErrors: { type: 'boolean' },
    } } },
  }, async (req) => {
    const cfg = { ...req.body };
    const blank = (v) => !v || v === MASK;
    try {
      if (cfg.instanceId && (blank(cfg.apiToken) || blank(cfg.adminPassword))) {
        const stored = await getInstance(cfg.instanceId);
        // Un secret stocké ne part jamais vers une autre cible que celle enregistrée.
        const same = baseUrlOf(stored.config) === baseUrlOf(cfg);
        if (blank(cfg.apiToken)) { if (!same) return { ok: false, error: 'token_required' }; cfg.apiToken = stored.config.apiToken; }
        if (blank(cfg.adminPassword)) cfg.adminPassword = same ? stored.config.adminPassword : undefined;
      }
      const api = createClient(cfg, ctx, { timeoutMs: 8000 });
      const health = await api.get('api/health');
      const org = await api.get('api/org');
      let admin = null;
      if (cfg.adminUser && cfg.adminPassword) admin = await api.admin.get('api/orgs').then(() => true, () => false);
      return { ok: true, version: health.version ?? null, org: org.name ?? null, admin };
    } catch (e) { return { ok: false, error: e instanceof GrafanaError ? e.code : 'error' }; }
  });
}
