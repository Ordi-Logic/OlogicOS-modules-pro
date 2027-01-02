// ctx.instance est résolu et autorisé par le cœur (secrets déchiffrés, jamais renvoyés). Erreurs : codes seulement.
import { createClient, GrafanaError } from './client.js';
import { collect } from './collect.js';
import { stateOf, loadLatest, audit } from './state.js';
import * as R from './read.js';
import * as A from './actions.js';
import * as S from './server.js';

/** Liste bornée pour l'IA : `total` et `truncated` signalent la coupure. */
const page = (key, items, limit) => {
  const n = Math.min(Math.max(Number(limit) || 200, 1), 2000);
  return { [key]: items.slice(0, n), total: items.length, truncated: items.length > n };
};
const api = (ctx) => createClient(ctx.instance.config, ctx, { signal: ctx.signal });
const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e instanceof GrafanaError ? e.code : 'error'); } };

/** Droits de l'appelant, transmis tels quels aux outils des modules associés. */
const principal = (ctx) => {
  const p = ctx.principal ?? {};
  return { actor: 'mcp', modules: p.modules ?? [], ...(p.role ? { role: p.role } : {}), ...(p.userId ? { userId: p.userId } : {}) };
};

const reader = (key, fn) => (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, [key]: await fn(api(ctx), args) }));
const writer = (name, fn, target) => (args, ctx) => guard(async () => {
  const t = target ? args[target] ?? '' : '';
  try {
    const r = await fn(api(ctx), args, { actor: 'OlogicOS MCP' });
    audit(ctx, ctx.instance, `mcp.${name}`, t, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { audit(ctx, ctx.instance, `mcp.${name}`, t, e.code ?? 'error'); throw e; }
});

export const getStatus = (_args, ctx) => guard(async () => {
  const s = stateOf(ctx.instance.id);
  if (!s.snapshot || Date.now() - s.lastAt > 60_000) await collect(ctx.instance, ctx, { signal: ctx.signal, force: true });
  const { datasources = [], alerts: _alerts, ...snap } = (await loadLatest(ctx, ctx.instance.id)) ?? { status: 'unknown' };
  return { instanceId: ctx.instance.id, ...snap, unhealthyDatasources: datasources.filter((d) => d.health === 'error').map((d) => d.name) };
});

const lister = (key, fn) => (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, ...page(key, await fn(api(ctx), args), args.limit) }));

export const listDatasources = lister('datasources', R.datasources);
export const testDatasource = reader('result', A.testDatasource);
export const searchDashboards = reader('dashboards', R.searchDashboards);
export const listFolders = reader('folders', R.folders);
export const exportDashboard = reader('export', R.exportDashboard);
export const listAlerts = reader('alerts', R.alerts);
export const listAlertRules = reader('rules', R.alertRules);
export const listSilences = reader('silences', R.silences);
export const listContactPoints = lister('contactPoints', R.contactPoints);
export const listUsers = lister('users', R.users);
export const listServerUsers = reader('users', R.serverUsers);
export const listOrgs = reader('orgs', R.orgs);
export const listServiceAccounts = reader('accounts', R.serviceAccounts);
export const listPlugins = lister('plugins', R.plugins);

export const importDashboard = writer('dashboard.import', A.importDashboard);
export const deleteDashboard = writer('dashboard.delete', A.deleteDashboard, 'uid');
export const pauseAlertRule = writer('rule.pause', A.pauseRule, 'uid');
export const deleteAlertRule = writer('rule.delete', A.deleteRule, 'uid');
export const createSilence = writer('silence.create', A.createSilence);
export const expireSilence = writer('silence.expire', A.expireSilence, 'silenceId');
export const createUser = writer('user.create', A.createUser, 'login');
export const setUserRole = writer('user.role', A.setUserRole, 'userId');
export const setUserDisabled = writer('user.disabled', A.setUserDisabled, 'userId');
export const deleteUser = writer('user.delete', A.deleteUser, 'userId');
export const createOrg = writer('org.create', A.createOrg, 'name');
export const deleteOrg = writer('org.delete', A.deleteOrg, 'orgId');
export const createServiceAccount = writer('account.create', A.createServiceAccount, 'name');
export const deleteServiceAccount = writer('account.delete', A.deleteServiceAccount, 'accountId');
export const createDatasource = writer('datasource.create', A.createDatasource, 'name');
export const updateDatasource = writer('datasource.update', A.updateDatasource, 'uid');
export const deleteDatasource = writer('datasource.delete', A.deleteDatasource, 'uid');
export const installPlugin = writer('plugin.install', A.installPlugin, 'pluginId');
export const uninstallPlugin = writer('plugin.uninstall', A.uninstallPlugin, 'pluginId');

/** Les journaux d'un serveur ne sont pas ouverts au rôle lecture seule. */
const notViewer = (ctx) => { if (ctx.principal?.role === 'viewer') throw new GrafanaError('FORBIDDEN'); };

export const serverStatus = (args, ctx) => guard(async () => {
  notViewer(ctx);
  const status = await S.serverStatus(ctx, ctx.instance.id, principal(ctx));
  const logs = args.logs ? (await S.serverLogs(ctx, ctx.instance.id, principal(ctx), args.lines)).text : undefined;
  return { instanceId: ctx.instance.id, ...status, ...(logs === undefined ? {} : { untrusted: true, logs }) };
});

export const serverControl = (args, ctx) => guard(async () => {
  notViewer(ctx);
  try {
    const r = await S.serverControl(ctx, ctx.instance.id, principal(ctx), args.action);
    audit(ctx, ctx.instance, `mcp.server.${args.action}`, r.target, 'ok');
    return { instanceId: ctx.instance.id, ...r };
  } catch (e) { audit(ctx, ctx.instance, `mcp.server.${args.action}`, 'server', e.code ?? 'error'); throw e; }
});
