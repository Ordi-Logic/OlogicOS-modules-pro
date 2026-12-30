// Collecte : santé, sources de données testées, alertes actives. Une cible en panne est un résultat, pas une exception.
import { createClient, hasAdmin, GrafanaError } from './client.js';
import * as R from './read.js';
import { stateOf, load, save } from './state.js';

const MAX_HEALTH = 50;
const MAX_NEW_ALERTS = 20;

async function read(api) {
  const health = await api.get('api/health');
  const org = await api.get('api/org'); // vérifie le jeton (api/health est anonyme)
  const unavailable = [];
  const section = async (name, fn, fallback) => {
    try { return await fn(); } catch (e) { if (!(e instanceof GrafanaError)) throw e; unavailable.push({ section: name, code: e.code }); return fallback; }
  };
  const sources = await section('datasources', () => R.datasources(api), null);
  for (let i = 0; sources && i < Math.min(sources.length, MAX_HEALTH); i += 5) {
    await Promise.all(sources.slice(i, i + 5).map(async (d) => { d.health = await R.datasourceHealth(api, d.uid).catch(() => 'unknown'); }));
  }
  const alerts = await section('alerts', () => R.alerts(api), null);
  const dashboards = await section('dashboards', () => R.searchDashboards(api, { limit: 500 }), null);
  return {
    version: health.version ?? null, database: health.database ?? null, org: org.name ?? null,
    datasources: sources ?? [], alerts: alerts ?? [], unavailable,
    counts: {
      datasources: sources?.length ?? null, unhealthy: sources?.filter((d) => d.health === 'error').length ?? null,
      dashboards: dashboards?.length ?? null, firing: alerts?.length ?? null,
    },
  };
}

/** Événements de transition. `prev` null = première collecte : seuls les problèmes sont signalés. */
export function transitions(prev, snap) {
  const events = [];
  const emit = (type, severity, payload) => events.push({ type: `grafana.${type}`, severity, payload });
  const memory = { down: snap.status === 'down', unhealthy: prev?.unhealthy ?? {}, firing: prev?.firing ?? {} };
  if (memory.down) {
    if (!prev?.down) emit('server.offline', 'critical', { error: snap.error ?? null });
    return { events, memory };
  }
  if (prev?.down) emit('server.recovered', 'info', {});
  const failed = new Set(snap.unavailable.map((u) => u.section));

  if (!failed.has('datasources')) {
    memory.unhealthy = {};
    for (const d of snap.datasources) {
      if (d.health !== 'error') continue;
      memory.unhealthy[d.uid] = d.name;
      if (!prev?.unhealthy?.[d.uid]) emit('datasource.unhealthy', 'warning', { entity: { id: d.uid, name: d.name } });
    }
    for (const [uid, name] of Object.entries(prev?.unhealthy ?? {})) if (!memory.unhealthy[uid]) emit('datasource.recovered', 'info', { entity: { id: uid, name } });
  }
  if (!failed.has('alerts')) {
    memory.firing = {};
    let fresh = 0;
    for (const a of snap.alerts) {
      memory.firing[a.fingerprint] = a.name;
      if (!prev?.firing?.[a.fingerprint] && fresh++ < MAX_NEW_ALERTS) emit('alert.firing', 'warning', { entity: { id: a.fingerprint, name: a.name }, folder: a.folder });
    }
    for (const [id, name] of Object.entries(prev?.firing ?? {})) if (!(id in memory.firing)) emit('alert.resolved', 'info', { entity: { id, name } });
  }
  return { events, memory };
}

async function run(instance, ctx, signal) {
  const s = stateOf(instance.id);
  const base = { ts: new Date().toISOString(), adminConfigured: hasAdmin(instance.config) };
  let snapshot;
  try {
    const data = await read(createClient(instance.config, ctx, { signal }));
    const degraded = data.database !== 'ok' || data.counts.unhealthy > 0 || data.unavailable.length > 0;
    snapshot = { ...base, status: degraded ? 'degraded' : 'ok', ...data };
  } catch (e) {
    if (!(e instanceof GrafanaError)) throw e;
    snapshot = { ...base, status: 'down', error: e.code, datasources: [], alerts: [], unavailable: [], counts: {} };
  }
  s.memory ??= await load(ctx, instance.id, 'memory');
  const { events, memory } = transitions(s.memory, snapshot);
  s.memory = memory;
  s.snapshot = snapshot;
  s.lastAt = Date.now();
  await save(ctx, instance.id, 'memory', memory);
  await save(ctx, instance.id, 'last', snapshot);
  for (const e of events) ctx.events.emit(e.type, e.payload, { instanceId: instance.id, severity: e.severity, persist: true });
  ctx.events.emit('grafana.metrics', { status: snapshot.status }, { instanceId: instance.id });
  return snapshot;
}

/** Une seule collecte à la fois ; sans `force`, respecte pollingIntervalSec (retour null = tick sauté). */
export async function collect(instance, ctx, { signal, force = false } = {}) {
  const s = stateOf(instance.id);
  const every = Math.max(15, Number(instance.config.pollingIntervalSec) || 60) * 1000;
  if (!force && Date.now() - s.lastAt < every - 1000) return null;
  s.running ??= run(instance, ctx, signal).finally(() => { s.running = null; });
  return s.running;
}
