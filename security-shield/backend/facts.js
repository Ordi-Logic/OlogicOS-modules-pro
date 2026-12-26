// Collecte des « security facts » : découverte dynamique des outils `*_get_security_facts` via ctx.mcp (aucun nom de module codé en dur).
// Contrat (factsVersion 1) :
//   { factsVersion: 1, ts,
//     hosts[]      ({ key, name, ips[], ports[] ({ port, service? }) }),
//     entries[]    ({ type: 'dns', name, ips[], proxied } | { type: 'wan-rule', ip, port }),
//     weaknesses[] ({ kind, host? (clé d'hôte), data{}, ref{} }),
//     blind[]?     (ce que la source n'a PAS pu lire, liste fermée BLIND) }
// Une entrée `wan-rule` peut préciser `nat` (redirection de port), `confirmed: false` et `rule` (uuid du `ref` de sa faiblesse).
// La gravité n'est jamais fournie par la source : elle est décidée par `rules.js`. Les documents sont des entrées NON FIABLES.
const SUFFIX = '_get_security_facts';
const MAX = 2000;
const BLIND = ['port-forwards'];

const str = (v, max = 128) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const port = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) <= 65535 ? Number(v) : null);
const list = (v, max = MAX) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, max) : []);
const ips = (v) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 45).toLowerCase()).filter((x) => /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]{3,45})$/.test(x)))].slice(0, 16) : []);
/** Seules des valeurs scalaires, bornées, traversent. */
const scalars = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 12).flatMap(([k, v]) => {
  if (typeof v === 'string') return [[str(k, 40), str(v, 200)]];
  if (typeof v === 'boolean' || Number.isFinite(v)) return [[str(k, 40), v]];
  return [];
}));

/** Valide/normalise un document ; null s'il est inutilisable. */
export function sanitizeFacts(doc) {
  if (!doc || typeof doc !== 'object' || doc.factsVersion !== 1) return null;
  const hosts = list(doc.hosts).map((h) => ({
    key: str(h.key, 96), name: str(h.name, 128), ips: ips(h.ips),
    ports: list(h.ports, 200).map((p) => ({ port: port(p.port), service: str(p.service, 40) })).filter((p) => p.port),
  })).filter((h) => h.key);
  const entries = list(doc.entries).flatMap((e) => {
    if (e.type === 'dns') return str(e.name, 253) ? [{ type: 'dns', name: str(e.name, 253).toLowerCase(), ips: ips(e.ips), proxied: e.proxied === true }] : [];
    if (e.type === 'wan-rule') return [{ type: 'wan-rule', ip: ips([e.ip])[0] ?? null, port: port(e.port), nat: e.nat === true, confirmed: e.confirmed !== false, rule: str(e.rule, 64) }];
    return [];
  });
  const weaknesses = list(doc.weaknesses).map((w) => ({ kind: str(w.kind, 48), host: str(w.host, 96), data: scalars(w.data), ref: scalars(w.ref) })).filter((w) => w.kind);
  const blind = BLIND.filter((b) => Array.isArray(doc.blind) && doc.blind.includes(b));
  return { factsVersion: 1, ts: Number.isFinite(doc.ts) ? doc.ts : Date.now(), hosts, entries, weaknesses, blind };
}

const sourceTools = (ctx) => (ctx.mcp.listTools({ actor: 'collector', readOnly: true, internal: true }) ?? []).filter((t) => t.name.endsWith(SUFFIX) && t.moduleId);

async function collectOne(ctx, tool, instance, signal) {
  try {
    const r = await ctx.mcp.callTool(tool.name, { instanceId: instance.instanceId }, { actor: 'collector', readOnly: true, internal: true, signal });
    return r.found && !r.isError ? sanitizeFacts(r.value) : null;
  } catch { return null; }
}

/**
 * Collecte toutes les sources (appel système, non filtré : le filtrage se fait à la LECTURE, voir engine.js).
 * Une source en échec garde ses dernières données, marquées `ok: false`. `only` : ne rafraîchir que cette instance.
 */
export async function collectSources(ctx, { signal, previous = [], only = null } = {}) {
  const tools = sourceTools(ctx);
  const listed = await ctx.mcp.callTool('ologicos_list_instances', {}, { actor: 'collector', readOnly: true, signal });
  if (!listed.found || listed.isError || !Array.isArray(listed.value)) throw Object.assign(new Error('UNAVAILABLE'), { code: 'UNAVAILABLE' });
  const instances = listed.value.filter((i) => i.enabled !== false);
  const jobs = tools.flatMap((tool) => instances.filter((i) => i.moduleId === tool.moduleId).map((instance) => ({ tool, instance })));
  const before = new Map(previous.map((s) => [s.instanceId, s]));
  return Promise.all(jobs.map(async ({ tool, instance }) => {
    const base = { moduleId: instance.moduleId, instanceId: String(instance.instanceId), name: str(instance.name, 80) };
    const old = before.get(base.instanceId);
    if (only && base.instanceId !== only && old) return old;
    const facts = await collectOne(ctx, tool, instance, signal);
    if (facts) return { ...base, ok: true, checkedAt: new Date().toISOString(), facts };
    return { ...base, ok: false, checkedAt: old?.checkedAt ?? null, facts: old?.facts ?? null };
  }));
}
