// Lectures : formes réduites (aucun secret, aucun réglage de point de contact).
import * as V from './validate.js';

const list = (v) => (Array.isArray(v) ? v : []);
const clip = (v, n = 300) => (typeof v === 'string' ? v.slice(0, n) : null);
const safeUrl = (v) => String(v ?? '').replace(/\/\/[^/@\s]*@/, '//').slice(0, 500);

export const datasourceView = (d) => ({
  uid: d.uid, name: d.name, type: d.type, url: safeUrl(d.url), database: d.database || d.jsonData?.database || null,
  isDefault: d.isDefault === true, readOnly: d.readOnly === true,
});

export const datasources = async (api) => list(await api.get('api/datasources')).map(datasourceView);

/** `ok` | `error` | `unsupported` (greffon sans test) | `unknown`. Le message distant n'est pas relayé. */
export async function datasourceHealth(api, uid) {
  const r = await api.raw('GET', `api/datasources/uid/${V.uid(uid)}/health`);
  const status = String(r.body?.status ?? '').toUpperCase();
  if (r.status < 300) return status === 'ERROR' ? 'error' : 'ok';
  if (r.status === 404 || r.status === 501) return 'unsupported';
  if (r.status === 401 || r.status === 403) return 'unknown';
  return 'error';
}

export async function alerts(api) {
  const rows = await api.get('api/alertmanager/grafana/api/v2/alerts', { active: true, silenced: false, inhibited: false });
  return list(rows).slice(0, 200).map((a) => ({
    fingerprint: String(a.fingerprint ?? ''), name: clip(a.labels?.alertname) ?? '—', severity: clip(a.labels?.severity, 40),
    folder: clip(a.labels?.grafana_folder), startsAt: a.startsAt ?? null, summary: clip(a.annotations?.summary ?? a.annotations?.description),
    labels: Object.fromEntries(Object.entries(a.labels ?? {}).filter(([k]) => !k.startsWith('__')).slice(0, 20).map(([k, v]) => [k, clip(v, 200)])),
  }));
}

export async function alertRules(api) {
  const [rules, state] = await Promise.all([
    api.get('api/v1/provisioning/alert-rules'),
    api.get('api/prometheus/grafana/api/v1/rules').catch(() => null),
  ]);
  const states = new Map();
  for (const g of list(state?.data?.groups)) for (const r of list(g.rules)) states.set(r.uid ?? `${g.name}\n${r.name}`, { state: r.state, health: r.health });
  return list(rules).slice(0, 500).map((r) => {
    const s = states.get(r.uid) ?? states.get(`${r.ruleGroup}\n${r.title}`);
    return { uid: r.uid, title: r.title, group: r.ruleGroup, folderUid: r.folderUID, paused: r.isPaused === true, provisioned: !!r.provenance, state: s?.state ?? null, health: s?.health ?? null };
  });
}

export async function silences(api) {
  return list(await api.get('api/alertmanager/grafana/api/v2/silences')).filter((s) => s.status?.state !== 'expired').slice(0, 200).map((s) => ({
    id: s.id, state: s.status?.state ?? null, startsAt: s.startsAt, endsAt: s.endsAt, comment: clip(s.comment), createdBy: clip(s.createdBy, 100),
    matchers: list(s.matchers).map((m) => ({ name: m.name, value: m.value, isRegex: m.isRegex === true, isEqual: m.isEqual !== false })),
  }));
}

export const contactPoints = async (api) => list(await api.get('api/v1/provisioning/contact-points')).map((c) => ({ uid: c.uid, name: c.name, type: c.type }));

export const folders = async (api) => list(await api.get('api/folders', { limit: 500 })).map((f) => ({ uid: f.uid, title: f.title }));

/** Lien ouvrable : `url` de Grafana inclut déjà un éventuel sous-chemin. */
const linkOf = (api, url) => (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? new URL(url, api.baseUrl).href : null);

export async function searchDashboards(api, { query, folderUid, limit = 200 } = {}) {
  const rows = await api.get('api/search', {
    type: 'dash-db', limit: Math.min(Number(limit) || 200, 500),
    ...(query ? { query: String(query).slice(0, 200) } : {}), ...(folderUid ? { folderUIDs: V.uid(folderUid) } : {}),
  });
  return list(rows).map((d) => ({ uid: d.uid, title: d.title, folderUid: d.folderUid ?? null, folder: d.folderTitle ?? null, tags: list(d.tags).slice(0, 20), url: linkOf(api, d.url) }));
}

export async function exportDashboard(api, { uid }) {
  const r = await api.get(`api/dashboards/uid/${V.uid(uid)}`);
  if (!r.dashboard) throw V.bad('PROTOCOL');
  return { folderUid: r.meta?.folderUid || null, folder: r.meta?.folderTitle ?? null, dashboard: { ...r.dashboard, id: null } };
}

const EXPORT_BYTES = 8 * 1024 * 1024;

export async function exportAll(api) {
  const found = await searchDashboards(api, { limit: 500 });
  const out = []; let bytes = 0;
  for (let i = 0; i < found.length; i += 4) {
    const chunk = await Promise.all(found.slice(i, i + 4).map((d) => exportDashboard(api, d)));
    bytes += Buffer.byteLength(JSON.stringify(chunk));
    if (bytes > EXPORT_BYTES) throw V.bad('TOO_LARGE');
    out.push(...chunk);
  }
  return { exportedAt: new Date().toISOString(), truncated: found.length >= 500, dashboards: out };
}

export const users = async (api) => list(await api.get('api/org/users')).map((u) => ({
  id: u.userId, login: u.login, name: u.name, email: u.email, role: u.role, disabled: u.isDisabled === true, lastSeenAt: u.lastSeenAt ?? null,
}));
/** Tous les comptes du serveur (administrateur serveur). */
export const serverUsers = async (api) => list(await api.admin.get('api/users', { perpage: 500 })).map((u) => ({
  id: u.id, login: u.login, name: u.name, email: u.email, admin: u.isAdmin === true, disabled: u.isDisabled === true,
}));
export const orgs = async (api) => list(await api.admin.get('api/orgs', { perpage: 500 })).map((o) => ({ id: o.id, name: o.name }));
export const serviceAccounts = async (api) => list((await api.get('api/serviceaccounts/search', { perpage: 500 })).serviceAccounts).map((s) => ({
  id: s.id, name: s.name, login: s.login, role: s.role, disabled: s.isDisabled === true, tokens: s.tokens ?? 0,
}));
export const serviceAccountTokens = async (api, { accountId }) => list(await api.get(`api/serviceaccounts/${V.id(accountId)}/tokens`)).map((k) => ({
  id: k.id, name: k.name, created: k.created, expiration: k.expiration ?? null, expired: k.hasExpired === true, lastUsedAt: k.lastUsedAt ?? null,
}));
export const plugins = async (api) => list(await api.get('api/plugins', { embedded: 0 })).map((p) => ({
  id: p.id, name: p.name, type: p.type, version: p.info?.version ?? null, enabled: p.enabled === true, hasUpdate: p.hasUpdate === true,
  core: p.signature === 'internal',
}));
