// Écritures. Chaque fonction valide ses arguments ; routes et outils MCP partagent ce code.
import * as V from './validate.js';
import { datasourceHealth } from './read.js';

const PROVISIONING = { headers: { 'X-Disable-Provenance': 'true' } };
const enc = encodeURIComponent;

// ── Tableaux de bord ──────────────────────────────────────────────────────────
export async function importDashboard(api, { dashboard, folderUid, overwrite }) {
  let d = V.object(dashboard);
  if (d.dashboard && !d.panels) d = V.object(d.dashboard); // accepte la forme { dashboard: … } d'un export
  if (Array.isArray(d.__inputs) && d.__inputs.length) throw V.bad('inputs_unsupported');
  V.text(d.title, 250);
  const r = await api.post('api/dashboards/db', { dashboard: { ...d, id: null }, overwrite: overwrite === true, ...(folderUid ? { folderUid: V.uid(folderUid) } : {}) });
  return { ok: true, uid: r.uid };
}
export async function deleteDashboard(api, { uid }) { await api.del(`api/dashboards/uid/${V.uid(uid)}`); return { ok: true }; }

// ── Alerting ──────────────────────────────────────────────────────────────────
async function ruleOf(api, uid) {
  const rule = await api.get(`api/v1/provisioning/alert-rules/${V.uid(uid)}`);
  if (rule.provenance) throw V.bad('provisioned');
  return rule;
}
export async function pauseRule(api, { uid, paused }) {
  const rule = await ruleOf(api, uid);
  await api.put(`api/v1/provisioning/alert-rules/${uid}`, { ...rule, isPaused: paused === true }, PROVISIONING);
  return { ok: true, paused: paused === true };
}
export async function deleteRule(api, { uid }) {
  await ruleOf(api, uid);
  await api.del(`api/v1/provisioning/alert-rules/${uid}`, PROVISIONING);
  return { ok: true };
}
export async function createSilence(api, { matchers, durationMinutes, comment }, { actor = 'OlogicOS' } = {}) {
  if (!Array.isArray(matchers) || !matchers.length || matchers.length > 20) throw V.bad();
  const minutes = Number(durationMinutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 43_200) throw V.bad();
  const r = await api.post('api/alertmanager/grafana/api/v2/silences', {
    matchers: matchers.map((m) => ({ name: V.text(m?.name), value: V.text(m?.value, 500), isRegex: m.isRegex === true, isEqual: m.isEqual !== false })),
    startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + minutes * 60_000).toISOString(),
    comment: V.text(comment, 500), createdBy: actor,
  });
  return { ok: true, id: r?.silenceID ?? null };
}
export async function expireSilence(api, { silenceId }) { await api.del(`api/alertmanager/grafana/api/v2/silence/${V.uid(silenceId)}`); return { ok: true }; }

// ── Utilisateurs ──────────────────────────────────────────────────────────────
export async function setUserRole(api, { userId, role }) { await api.patch(`api/org/users/${V.id(userId)}`, { role: V.role(role) }); return { ok: true }; }
export async function addOrgUser(api, { login, role }) { await api.post('api/org/users', { loginOrEmail: V.text(login), role: V.role(role) }); return { ok: true }; }
/** Grafana SUPPRIME un compte retiré de sa seule organisation : le compte utilisé par OlogicOS est protégé. */
export async function removeOrgUser(api, { userId }) {
  const n = V.id(userId);
  const me = String(api.cfg.adminUser ?? '').toLowerCase();
  if (me) {
    const u = (await api.get('api/org/users')).find((x) => x.userId === n);
    if ([u?.login, u?.email].some((v) => String(v ?? '').toLowerCase() === me)) throw V.bad('self');
  }
  await api.del(`api/org/users/${n}`);
  return { ok: true };
}

export async function createUser(api, { login, password, email, name, role }) {
  const wanted = role ? V.role(role) : null;
  const user = { login: V.text(login), password: V.password(password), ...(email ? { email: V.text(email) } : {}), ...(name ? { name: V.text(name) } : {}) };
  const r = await api.admin.post('api/admin/users', user);
  if (wanted) { // rôle dans l'organisation du jeton : le compte y est peut-être déjà
    try { await setUserRole(api, { userId: r.id, role: wanted }); }
    catch (e) { if (e.code !== 'NOT_FOUND') throw e; await addOrgUser(api, { login: user.login, role: wanted }); }
  }
  return { ok: true, id: r.id };
}

/** Le compte administrateur utilisé par OlogicOS ne se désactive ni ne se supprime d'ici. */
async function notSelf(api, userId) {
  const n = V.id(userId);
  const u = await api.admin.get(`api/users/${n}`);
  const me = String(api.cfg.adminUser ?? '').toLowerCase();
  if ([u.login, u.email].some((v) => String(v ?? '').toLowerCase() === me)) throw V.bad('self');
  return n;
}
export async function setUserDisabled(api, { userId, disabled }) {
  const n = await notSelf(api, userId);
  await api.admin.post(`api/admin/users/${n}/${disabled === true ? 'disable' : 'enable'}`);
  return { ok: true };
}
export async function setUserPassword(api, { userId, password }) {
  await api.admin.put(`api/admin/users/${V.id(userId)}/password`, { password: V.password(password) });
  return { ok: true };
}
export async function deleteUser(api, { userId }) { const n = await notSelf(api, userId); await api.admin.del(`api/admin/users/${n}`); return { ok: true }; }

// ── Organisations ─────────────────────────────────────────────────────────────
export async function createOrg(api, { name }) { const r = await api.admin.post('api/orgs', { name: V.text(name) }); return { ok: true, id: r.orgId }; }
export async function renameOrg(api, { orgId, name }) { await api.admin.put(`api/orgs/${V.id(orgId)}`, { name: V.text(name) }); return { ok: true }; }
export async function deleteOrg(api, { orgId }) {
  const n = V.id(orgId);
  if ((await api.get('api/org')).id === n) throw V.bad('self'); // organisation du jeton
  await api.admin.del(`api/orgs/${n}`);
  return { ok: true };
}

// ── Comptes de service ────────────────────────────────────────────────────────
export async function createServiceAccount(api, { name, role }) {
  const r = await api.post('api/serviceaccounts', { name: V.text(name), role: V.role(role ?? 'Viewer') });
  return { ok: true, id: r.id };
}
export async function updateServiceAccount(api, { accountId, role, disabled }) {
  await api.patch(`api/serviceaccounts/${V.id(accountId)}`, { ...(role ? { role: V.role(role) } : {}), ...(typeof disabled === 'boolean' ? { isDisabled: disabled } : {}) });
  return { ok: true };
}
export async function deleteServiceAccount(api, { accountId }) { await api.del(`api/serviceaccounts/${V.id(accountId)}`); return { ok: true }; }
/** La valeur du jeton n'est rendue qu'ici, à l'interface : jamais par MCP, journal ni audit. */
export async function createToken(api, { accountId, name, days }) {
  const d = days === undefined || days === null ? 0 : Number(days);
  if (!Number.isInteger(d) || d < 0 || d > 3650) throw V.bad();
  const r = await api.post(`api/serviceaccounts/${V.id(accountId)}/tokens`, { name: V.text(name), ...(d ? { secondsToLive: d * 86_400 } : {}) });
  return { ok: true, token: r.key };
}
export async function deleteToken(api, { accountId, tokenId }) { await api.del(`api/serviceaccounts/${V.id(accountId)}/tokens/${V.id(tokenId)}`); return { ok: true }; }

// ── Sources de données ────────────────────────────────────────────────────────
export const SECRET_KINDS = ['password', 'basicAuthPassword', 'token'];

const line = (v, max) => (v === '' || v === undefined || v === null ? '' : V.text(v, max));

/** Champs communs ; seuls ceux fournis sont repris. Le secret part vers Grafana sans être conservé ici. */
function datasourceFields({ name, url, database, user, basicAuthUser, isDefault, jsonData, secret, secretKind }) {
  const out = {};
  if (name !== undefined) out.name = V.text(name);
  if (url !== undefined) out.url = line(url, 2048);
  if (database !== undefined) out.database = line(database, 190);
  if (user !== undefined) out.user = line(user, 190);
  if (basicAuthUser !== undefined) { out.basicAuthUser = line(basicAuthUser, 190); out.basicAuth = !!out.basicAuthUser; }
  if (typeof isDefault === 'boolean') out.isDefault = isDefault;
  if (jsonData !== undefined) out.jsonData = V.object(jsonData);
  if (secret) {
    const kind = secretKind ?? 'password';
    if (!SECRET_KINDS.includes(kind) || typeof secret !== 'string' || secret.length > 8192) throw V.bad();
    out.secureJsonData = { [kind]: secret };
  }
  return out;
}

export async function createDatasource(api, args) {
  const body = { access: 'proxy', ...datasourceFields(args), type: V.pluginId(args.type) };
  if (!body.name) throw V.bad();
  const r = await api.post('api/datasources', body);
  return { ok: true, uid: r.datasource?.uid ?? null };
}
export async function updateDatasource(api, args) {
  const path = `api/datasources/uid/${V.uid(args.uid)}`;
  const cur = await api.get(path);
  if (cur.readOnly) throw V.bad('provisioned');
  const next = datasourceFields(args);
  // Un secret conservé par Grafana ne part jamais vers une autre adresse : il faut le ressaisir.
  const stored = Object.values(cur.secureJsonFields ?? {}).some(Boolean);
  if (stored && next.url !== undefined && next.url !== (cur.url ?? '') && !next.secureJsonData) throw V.bad('secret_required');
  const { secureJsonFields: _s, ...rest } = cur;
  await api.put(path, { ...rest, ...next, ...(next.jsonData ? { jsonData: { ...cur.jsonData, ...next.jsonData } } : {}) });
  return { ok: true };
}
export async function deleteDatasource(api, { uid }) { await api.del(`api/datasources/uid/${V.uid(uid)}`); return { ok: true }; }
export const testDatasource = async (api, { uid }) => ({ health: await datasourceHealth(api, uid) });

// ── Greffons ──────────────────────────────────────────────────────────────────
export async function installPlugin(api, { pluginId, version }) {
  await api.admin.post(`api/plugins/${enc(V.pluginId(pluginId))}/install`, version ? { version: V.text(version, 40) } : {});
  return { ok: true };
}
export async function uninstallPlugin(api, { pluginId }) { await api.admin.post(`api/plugins/${enc(V.pluginId(pluginId))}/uninstall`); return { ok: true }; }
