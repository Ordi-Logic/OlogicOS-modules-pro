import { createClient } from './session.js';
import { retrieveAll, retrieve, retrieveOne } from './inventory.js';
import { str, items } from './soap.js';
import * as C from './collectors.js';
import { stateOf, persistSnapshot, rememberTasks } from './state.js';

const LICENSE_MS = 600_000;
const FAIL_BEFORE_DOWN = 2;
const HYSTERESIS = 3;
const CRITICAL_PCT = 95;
const GRACE_MS = 120_000;
const STOP_OPS = new Set(['VirtualMachine.powerOff', 'VirtualMachine.shutdownGuest', 'VirtualMachine.suspend', 'VirtualMachine.destroy', 'Datacenter.powerOnVm']);
const round1 = (n) => Math.round(n * 10) / 10;
export const warnOf = (cfg) => Math.min(Math.max(Number(cfg?.usageWarnPct) || 85, 50), 99);

const wrap = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, code: e.code ?? 'error' }));

async function recentTasks(client) {
  const tm = str(client.content.taskManager);
  const { recentTask } = await retrieveOne(client, 'TaskManager', tm, ['recentTask']);
  const ids = items(recentTask).map(str).slice(-40);
  return (await retrieve(client, 'Task', ids, ['info'])).map(C.normTask);
}

async function licenseName(client) {
  const lm = str(client.content.licenseManager);
  if (!lm) return null;
  const { licenses } = await retrieveOne(client, 'LicenseManager', lm, ['licenses']);
  return str(items(licenses)[0]?.name);
}

/** Lit l'inventaire. L'échec des hôtes fait échouer la collecte ; le reste est signalé « indisponible ». */
export async function readInventory(client) {
  const hosts = (await retrieveAll(client, 'HostSystem', C.INVENTORY.HostSystem)).map(C.normHost);
  const [vms, datastores, tasks] = await Promise.all([
    wrap(retrieveAll(client, 'VirtualMachine', C.INVENTORY.VirtualMachine).then((l) => l.map(C.normVm))),
    wrap(retrieveAll(client, 'Datastore', C.INVENTORY.Datastore).then((l) => l.map(C.normDatastore))),
    wrap(recentTasks(client)),
  ]);
  return { hosts, vms, datastores, tasks };
}

/** Construit le snapshot (pure, exportée pour les tests). */
export function buildSnapshot({ inventory, product = null, license = null, now, warnPct = 85, activeStorage = new Set() }) {
  const { hosts, vms: v, datastores: d, tasks: t } = inventory;
  const vms = v.ok ? v.v : [];
  const datastores = d.ok ? d.v : [];
  const tasks = (t.ok ? t.v : []).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const unavailable = [['vms', v], ['datastores', d], ['tasks', t]].filter(([, r]) => !r.ok).map(([section, r]) => ({ section, code: r.code }));

  const alerts = [];
  for (const h of hosts) {
    h.vmCount = vms.filter((x) => x.host === h.id && !x.template).length;
    if (h.connection !== 'connected') { alerts.push({ kind: 'host-disconnected', id: h.name, severity: 'critical' }); continue; }
    if ((h.memPct ?? 0) >= warnPct) alerts.push({ kind: 'host-memory', id: h.name, severity: 'warning', pct: h.memPct });
    if (h.health.length) alerts.push({ kind: 'hardware-health', id: h.name, severity: h.health.some((s) => s.state === 'red') ? 'critical' : 'warning' });
  }
  for (const s of datastores) {
    if (!s.accessible) { alerts.push({ kind: 'datastore-inaccessible', id: s.name, severity: 'critical' }); continue; }
    if (s.pct !== null && (s.pct >= warnPct || (activeStorage.has(s.name) && s.pct >= warnPct - HYSTERESIS))) alerts.push({ kind: 'datastore-high', id: s.name, severity: s.pct >= CRITICAL_PCT ? 'critical' : 'warning', pct: s.pct });
  }

  const real = vms.filter((x) => !x.template);
  const up = hosts.filter((h) => h.connection === 'connected');
  const cores = up.reduce((a, h) => a + (h.cpuCores ?? 0), 0);
  const mem = up.reduce((a, h) => a + (h.maxMemB ?? 0), 0);
  const totals = {
    hostsOnline: up.length, hostsTotal: hosts.length,
    vmsRunning: real.filter((x) => x.status === 'running').length, vmsStopped: real.filter((x) => x.status === 'stopped').length, vmsSuspended: real.filter((x) => x.status === 'suspended').length,
    cpuPct: cores ? round1(up.reduce((a, h) => a + (h.cpuPct ?? 0) * (h.cpuCores ?? 0), 0) / cores) : null,
    memPct: mem ? round1((up.reduce((a, h) => a + (h.memB ?? 0), 0) / mem) * 100) : null,
  };
  const empty = hosts.length === 0; // compte sans rôle sur l'inventaire
  return { ts: new Date(now).toISOString(), status: alerts.length || empty ? 'degraded' : 'ok', ...(empty ? { error: 'NO_RESOURCES' } : {}), product, license, hosts, vms, datastores, tasks, totals, alerts, unavailable };
}

const hostEntity = (name) => ({ type: 'host', id: name, name });

/** Compare deux snapshots et émet les événements (rien au premier passage). */
export function transitions(prev, snap, ctx, instance, st, now = Date.now()) {
  const emit = (type, payload, severity) => ctx.events.emit(type, payload, { instanceId: instance.id, severity, persist: true });
  const before = new Map(prev.hosts.map((h) => [h.id, h]));
  for (const h of snap.hosts) {
    const was = before.get(h.id);
    if (!was) continue;
    const on = h.connection === 'connected'; const wasOn = was.connection === 'connected';
    if (wasOn && !on) emit('vmware-esxi.host-disconnected', { host: h.name, entity: hostEntity(h.name), rawOutput: `connection: ${h.connection}` }, 'critical');
    else if (!wasOn && on) emit('vmware-esxi.host-recovered', { host: h.name, entity: hostEntity(h.name) }, 'info');
    if (on && wasOn && !was.health.length && h.health.length) emit('vmware-esxi.hardware-health', { host: h.name, sensors: h.health.map((s) => s.name), entity: hostEntity(h.name), rawOutput: h.health.map((s) => `${s.name}: ${s.state}`).join('\n') }, h.health.some((s) => s.state === 'red') ? 'critical' : 'warning');
    else if (on && was.health.length && !h.health.length) emit('vmware-esxi.hardware-recovered', { host: h.name, entity: hostEntity(h.name) }, 'info');
  }
  const prevVms = new Map(prev.vms.map((x) => [x.id, x]));
  for (const x of snap.vms) {
    const was = prevVms.get(x.id);
    if (!was || x.template || was.status !== 'running' || x.status !== 'stopped') continue;
    const wanted = snap.tasks.some((t) => t.entity === x.id && STOP_OPS.has(t.op) && (!t.endedAt || now - Date.parse(t.endedAt) < 5 * 60_000));
    const mine = now - (st.recent.get(x.id) ?? 0) < GRACE_MS;
    if (!wanted && !mine) emit('vmware-esxi.vm-stopped-unexpectedly', { vm: x.id, name: x.name, entity: { type: 'vm', id: x.id, name: x.name }, rawOutput: 'powerState: poweredOn -> poweredOff' }, 'warning');
  }
  const warnPct = warnOf(instance.config);
  const storage = (name, pct) => ({ datastore: name, pct, entity: { type: 'service', id: name, name }, metrics: [{ label: 'usage', value: pct, unit: '%', threshold: warnPct }] });
  const was = new Set(prev.alerts.filter((a) => a.kind === 'datastore-high').map((a) => a.id));
  const cur = new Map(snap.alerts.filter((a) => a.kind === 'datastore-high').map((a) => [a.id, a]));
  for (const [id, a] of cur) if (!was.has(id)) emit('vmware-esxi.datastore-high-usage', storage(id, a.pct), a.severity);
  const byName = new Map(snap.datastores.map((s) => [s.name, s]));
  for (const id of was) if (!cur.has(id) && byName.has(id)) emit('vmware-esxi.datastore-recovered', storage(id, byName.get(id).pct), 'info');
}

function failedTasks(snap, ctx, instance, st) {
  const done = snap.tasks.filter((t) => t.state === 'success' || t.state === 'error');
  if (st.seenTasks) {
    for (const t of done) {
      if (t.state !== 'error' || st.seenTasks.has(t.id)) continue;
      ctx.events.emit('vmware-esxi.task-failed', { task: t.id, op: t.op, target: t.entityName, error: t.error, entity: { type: 'service', id: t.entity ?? t.id, name: t.entityName ?? t.op }, rawOutput: `task: ${t.op}\nfault: ${t.error}` }, { instanceId: instance.id, severity: 'warning', persist: true });
    }
  }
  rememberTasks(instance.id, done.map((t) => t.id));
}

/** Collecte une instance. Une cible injoignable est un résultat ({status:'down'}), jamais une exception. */
export async function collect(instance, ctx, { signal, force = false } = {}) {
  const st = stateOf(instance.id);
  const every = Math.min(Math.max(Number(instance.config?.pollingIntervalSec) || 30, 10), 3600) * 1000;
  const now = Date.now();
  if (!force && st.lastAt && now - st.lastAt < every - 1000) return { status: st.snapshot?.status ?? 'unknown', skipped: true };
  if (st.running) return st.running;
  st.running = run(instance, ctx, signal, st, now).finally(() => { st.running = null; });
  return st.running;
}

async function run(instance, ctx, signal, st, now) {
  st.lastAt = now;
  const cfg = instance.config ?? {};
  let client; let inventory;
  try {
    client = await createClient(cfg, ctx, { instanceId: instance.id, signal });
    inventory = await readInventory(client);
  } catch (e) {
    const code = e.code ?? 'error';
    st.failures += 1;
    const status = st.failures >= FAIL_BEFORE_DOWN ? 'down' : 'degraded';
    st.snapshot = { ...(st.snapshot ?? {}), ts: new Date(now).toISOString(), status, error: code };
    ctx.events.emit('vmware-esxi.metrics', { status, error: code, ts: st.snapshot.ts }, { instanceId: instance.id, severity: 'info' });
    if (status === 'down' && st.prevStatus !== 'down') ctx.events.emit('vmware-esxi.down', { error: code, entity: { type: 'host', name: instance.name }, rawOutput: `error: ${code}` }, { instanceId: instance.id, severity: 'warning', persist: true });
    st.prevStatus = status;
    return { status };
  }

  st.failures = 0;
  if (now - st.licenseAt > LICENSE_MS) { st.licenseAt = now; st.license = await licenseName(client).catch(() => null); }
  const about = client.content.about;
  const product = { name: str(about?.fullName), version: str(about?.version), vcenter: client.isVCenter };
  const snapshot = buildSnapshot({ inventory, product, license: st.license, now, warnPct: warnOf(cfg), activeStorage: st.activeStorage });
  if (st.snapshot?.hosts) transitions(st.snapshot, snapshot, ctx, instance, st, now);
  failedTasks(snapshot, ctx, instance, st);
  if (st.prevStatus === 'down') ctx.events.emit('vmware-esxi.recovered', {}, { instanceId: instance.id, severity: 'info', persist: true });
  st.activeStorage = new Set(snapshot.alerts.filter((a) => a.kind === 'datastore-high').map((a) => a.id));
  st.prevStatus = snapshot.status;
  st.snapshot = snapshot;

  await persistSnapshot(ctx, instance.id, snapshot, { ts: snapshot.ts, totals: snapshot.totals, datastores: snapshot.datastores.map((s) => ({ id: s.name, pct: s.pct })) });
  ctx.events.emit('vmware-esxi.metrics', { status: snapshot.status, ts: snapshot.ts, totals: snapshot.totals, alerts: snapshot.alerts }, { instanceId: instance.id, severity: 'info' });
  return { status: snapshot.status };
}
