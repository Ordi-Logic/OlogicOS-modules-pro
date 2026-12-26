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
const mkInstance = (extra = {}) => ({ id: `i${++n}`, name: 'PG', ownerId: null, visibility: 'shared', config: { host: 'pg1', port: 5432, username: 'u' }, ...extra });
const { Readable } = await import('node:stream');
let file = 0;
const dump = async () => ({ stream: Readable.from([Buffer.from('abc')]), filename: `f${++file}.sql.gz`, done: Promise.resolve({ bytes: 3 }) });
const PLAN = { databases: ['app'], intervalHours: 24, keep: 2, storage: 'file-manager:1', path: '/bk' };
const H = 3_600_000;
const run = async (ctx, inst, now) => { const started = await runDueSchedules(inst, ctx, { now, dump }); return Promise.all(started); };

test('backup_database : un échec rapide est une erreur MCP (code seul)', async () => {
  const { ctx } = mkCtx();
  ctx.storage.open = async () => { throw Object.assign(new Error('secret détaillé'), { code: 'FORBIDDEN' }); };
  await assert.rejects(mcp.backupDatabase({ database: 'app', storage: 'file-manager:1' }, { ...ctx, instance: mkInstance(), principal: { role: 'admin' } }), { message: 'FORBIDDEN' });
});

test('planification : due à la première fois, puis seulement après l’intervalle ; rôle admin, hors IA', async () => {
  const { ctx, events, callers } = mkCtx();
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  const t0 = Date.now();
  assert.equal((await run(ctx, inst, t0)).length, 1);
  assert.equal((await run(ctx, inst, t0 + 23 * H)).length, 0);
  assert.equal((await run(ctx, inst, t0 + 24 * H)).length, 1);
  assert.deepEqual(callers[0], { role: 'admin' });
  const done = events.filter((e) => e.type === 'postgres-manager.backup-finished');
  assert.equal(done.length, 2);
  assert.equal(done[0].payload.database, 'app');
  assert.equal(done[0].payload.scheduled, true);
});

test('rétention : ne garde que « keep » sauvegardes planifiées, et ne supprime rien après un échec', async () => {
  let fail = false;
  const { ctx, events, removed } = mkCtx({ writeFails: () => fail });
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  const t0 = Date.now();
  for (let k = 0; k < 2; k++) { await run(ctx, inst, t0 + k * 24 * H); await new Promise((r) => setTimeout(r, 2)); }
  assert.equal(removed.length, 0);
  await run(ctx, inst, t0 + 48 * H);
  assert.equal(removed.length, 1);
  removed.length = 0;
  fail = true;
  await run(ctx, inst, t0 + 72 * H);
  assert.equal(removed.filter((p) => !p.endsWith(`f${file}.sql.gz`)).length, 0); // seul le fichier partiel
  const failed = events.find((e) => e.type === 'postgres-manager.backup-failed');
  assert.equal(failed.severity, 'warning');
  assert.equal(failed.payload.error, 'UNAVAILABLE');
});

test('cible modifiée : planification suspendue, aucune sauvegarde ni suppression', async () => {
  const { ctx, events, removed, callers } = mkCtx();
  const inst = mkInstance();
  await saveSchedule(ctx, inst, PLAN);
  inst.config = { ...inst.config, host: 'autre' };
  assert.equal((await run(ctx, inst, Date.now())).length, 0);
  assert.equal(callers.length, 0);
  assert.equal(removed.length, 0);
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

test('planification avec test : la sauvegarde réussie est restaurée dans une base temporaire ; écriture désactivée = alerte', async () => {
  for (const allowWriteQueries of [true, false]) {
    const { ctx, events } = mkCtx();
    const queries = [];
    ctx.connectors = { pg: { withPool: async (_t, fn) => fn({ query: async (q) => { queries.push(q); return { rows: q.startsWith('SELECT 1') ? [] : [{ n: 1 }] }; } }) } };
    ctx.storage.open = async () => ({ mkdir: async () => {}, write: async (_p, s) => { for await (const _ of s) { /* consomme */ } }, read: async () => ({ stream: Readable.from([Buffer.from('abc')]) }), remove: async () => {}, close: async () => {} });
    const inst = mkInstance();
    inst.config.allowWriteQueries = allowWriteQueries;
    await saveSchedule(ctx, inst, { ...PLAN, verify: true });
    const custom = async () => ({ stream: Readable.from([Buffer.from('abc')]), filename: 'a.dump', done: Promise.resolve({ bytes: 3 }) });
    await Promise.all(await runDueSchedules(inst, ctx, { now: H, dump: custom, verifyDeps: { probe: async () => true, restore: async () => {} } }));
    for (let i = 0; i < 100 && allowWriteQueries && !queries.some((q) => q.startsWith('DROP')); i++) await new Promise((ok) => setTimeout(ok, 5));
    assert.equal(queries.some((q) => q.startsWith('DROP DATABASE "ologicos_verify_')), allowWriteQueries);
    assert.equal(events.some((e) => e.type === 'postgres-manager.restore-test-failed' && e.payload.error === 'WRITE_DISABLED'), !allowWriteQueries);
  }
});
