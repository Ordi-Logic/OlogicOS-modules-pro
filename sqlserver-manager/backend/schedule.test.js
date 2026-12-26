import test from 'node:test';
import assert from 'node:assert/strict';
import * as mcp from './mcp.js';
import { saveSchedule, getSchedule, runDueSchedules } from './schedule.js';

// Base en mémoire limitée aux appels utilisés par le module.
function memDb() {
  const cols = new Map();
  const match = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
  const collection = (name) => {
    if (!cols.has(name)) cols.set(name, []);
    const rows = cols.get(name);
    const cursor = (list) => ({ sort: (s) => { const [[k, dir]] = Object.entries(s); return cursor([...list].sort((a, b) => String(a[k]).localeCompare(String(b[k])) * dir)); }, limit: (n) => cursor(list.slice(0, n)), toArray: async () => list.map((d) => ({ ...d })) });
    return {
      findOne: async (f) => { const d = rows.find((x) => match(x, f)); return d ? { ...d } : null; },
      find: (f = {}) => cursor(rows.filter((d) => match(d, f))),
      updateOne: async (f, u, o = {}) => { const d = rows.find((x) => match(x, f)); if (d) Object.assign(d, u.$set); else if (o.upsert) rows.push({ ...f, ...u.$set }); },
      insertOne: async (d) => { rows.push({ ...d }); },
    };
  };
  return { cols, forInstance: () => ({ collection }) };
}

function mkCtx({ writeFails = () => false } = {}) {
  const events = [], removed = [], callers = [];
  const h = { mkdir: async () => {}, write: async (p, s) => { for await (const _ of s) { /* consomme */ } if (writeFails()) throw Object.assign(new Error('x'), { code: 'UNAVAILABLE' }); }, remove: async (p) => { removed.push(p); }, close: async () => {} };
  const ctx = {
    db: memDb(), logger: { warn: () => {} },
    events: { emit: (type, payload, o) => events.push({ type, payload, ...o }) },
    storage: { list: async () => [{ ref: 'file-manager:1', name: 'NAS', access: 'write' }], open: async (caller) => { callers.push(caller); return h; } },
  };
  return { ctx, events, removed, callers };
}

let n = 0;
const mkInstance = (extra = {}) => ({ id: `i${++n}`, name: 'PG', ownerId: null, visibility: 'shared', config: { host: 'sql1', port: 1433, username: 'u' }, ...extra });
let failing = false;
const backup = async (_ctx, _cfg, { database }) => { if (failing) throw Object.assign(new Error('x'), { code: 'UNAVAILABLE' }); return { path: `/bak/${database}.bak`, location: 'sql-server-local', durationMs: 1 }; };
const PLAN = { databases: ['app'], intervalHours: 24, path: '' };
const H = 3_600_000;
const run = async (ctx, inst, now) => { const started = await runDueSchedules(inst, ctx, { now, backup }); return Promise.all(started); };

test('backup_database : un échec rapide est une erreur MCP (code seul)', async () => {
  const { ctx } = mkCtx();
  await assert.rejects(mcp.backupDatabase({ database: 'app' }, { ...ctx, instance: mkInstance(), principal: { role: 'admin' } }), Error);
});

test('planification : due à la première fois, puis seulement après l’intervalle ; rôle admin, hors IA', async () => {
  const { ctx, events } = mkCtx();
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  const t0 = Date.now();
  assert.equal((await run(ctx, inst, t0)).length, 1);
  assert.equal((await run(ctx, inst, t0 + 23 * H)).length, 0);
  assert.equal((await run(ctx, inst, t0 + 24 * H)).length, 1);
  const done = events.filter((e) => e.type === 'sqlserver-manager.backup-finished');
  assert.equal(done.length, 2);
  assert.equal(done[0].payload.database, 'app');
  assert.equal(done[0].payload.scheduled, true);
});

test('échec planifié : événement d’alerte', async () => {
  const { ctx, events } = mkCtx();
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  failing = true;
  await run(ctx, inst, Date.now());
  failing = false;
  const failed = events.find((e) => e.type === 'sqlserver-manager.backup-failed');
  assert.equal(failed.severity, 'warning');
  assert.equal(failed.payload.error, 'UNAVAILABLE');
});

test('cible modifiée : planification suspendue, aucune sauvegarde ni suppression', async () => {
  const { ctx, events } = mkCtx();
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  inst.config = { ...inst.config, host: 'autre' };
  assert.equal((await run(ctx, inst, Date.now())).length, 0);
  assert.equal(events.at(-1).payload.error, 'TARGET_CHANGED');
});

test('planification vide : désactivée', async () => {
  const { ctx } = mkCtx();
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  await saveSchedule(ctx, inst, { ...PLAN, databases: [] });
  assert.deepEqual((await getSchedule(ctx, inst.id)).databases, []);
  assert.equal((await run(ctx, inst, Date.now())).length, 0);
});
