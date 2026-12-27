import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { mongoRestore, startRestore, startVerify, checkNewDbName } from './restore.js';
import { backupJobs, summary } from './backupJobs.js';

const DATA = Buffer.from('archive');
const SHA = createHash('sha256').update(DATA).digest('hex');
let n = 0;
function makeDb(record, instance) {
  const cols = { backups: [record], restores: [] };
  const collection = (name) => {
    const rows = (cols[name] ??= []);
    const match = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
    return {
      findOne: async (f) => { const d = rows.find((x) => match(x, f)); return d ? { ...d } : null; },
      find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => rows.map((d) => ({ ...d })) }) }) }),
      updateOne: async (f, u, o = {}) => { const d = rows.find((x) => match(x, f)); if (d) Object.assign(d, u.$set); else if (o.upsert) rows.push({ ...f, ...u.$set }); },
      insertOne: async (d) => { rows.push({ ...d }); },
    };
  };
  return { cols, db: { forInstance: () => ({ collection }) } };
}

function setup({ existing = [], content = DATA, config = {}, collections = 2 } = {}) {
  const instance = { id: `mo${++n}`, name: 'MO', config: { connectionUri: 'mongodb://u:secret-mdp@h/', readOnlyMode: false, ...config } };
  const record = { id: `b${n}`, instanceId: instance.id, database: 'app', status: 'done', format: 'archive', sha256: SHA, storage: 'file-manager:1', path: '/bk/app.archive.gz', createdAt: new Date().toISOString() };
  const { cols, db } = makeDb(record, instance);
  const dropped = [], events = [];
  const mongoDb = (name) => ({
    admin: () => ({ command: async () => ({ databases: existing.map((x) => ({ name: x })) }) }),
    listCollections: () => ({ toArray: async () => Array.from({ length: collections }, (_, i) => ({ name: `c${i}`, type: 'collection' })) }),
    dropDatabase: async () => { dropped.push(name); },
  });
  const ctx = { db, logger: { warn: () => {} }, events: { emit: (type) => events.push(type) },
    connectors: { mongo: { withDb: async (t, fn) => fn(mongoDb(t.db)) } },
    storage: { open: async () => ({ read: async () => ({ stream: Readable.from([content]) }), close: async () => {} }) } };
  return { ctx, instance, record, dropped, events, cols };
}

const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const caller = { role: 'admin' };
const start = async (s, database = 'copie', d) => (await startRestore(s.ctx, s.instance, s.record.id, database, { caller, by: 'ui', deps: d })).done;
const verify = async (s, d) => { const r = await (await startVerify(s.ctx, s.instance, s.record.id, { caller, by: 'ui', deps: d })).done; await new Promise((ok) => setImmediate(ok)); return r; };
const calls = [];
const deps = (fail) => ({ probe: async () => true, restore: async (_cfg, a) => { calls.push(a); await access(a.file); if (fail) throw Object.assign(new Error('x'), { code: 'RESTORE_FAILED' }); } });

test('restauration : base sauvegardée lue vers le nouveau nom, conservée', async () => {
  const s = setup();
  const r = await start(s, 'copie', deps());
  assert.deepEqual([r.status, r.tables], ['done', 2]);
  assert.deepEqual([calls.at(-1).source, calls.at(-1).database, s.dropped], ['app', 'copie', []]);
  await assert.rejects(access(calls.at(-1).file));
});

test('refus : base existante (casse ignorée), lecture seule, nom invalide ; fichier altéré', async () => {
  const s = setup({ existing: ['Copie'] });
  assert.equal((await start(s, 'copie', deps())).error, 'EXISTS');
  assert.deepEqual(s.dropped, [], 'une base existante n\'est jamais supprimée');
  assert.equal(await code(start(setup({ config: { readOnlyMode: undefined } }), 'copie', deps())), 'read_only');
  for (const name of ['admin', 'a.b', 'a*', '-x', '']) assert.throws(() => checkNewDbName(name), { code: 'invalid_input' });
  const altered = setup({ content: Buffer.from('autre') });
  const before = calls.length;
  assert.equal((await start(altered, 'copie', deps())).error, 'CHECKSUM_MISMATCH');
  assert.deepEqual([calls.length, altered.dropped], [before, []]);
});

test('échec ou archive sans collection : la base visée est supprimée', async () => {
  for (const [s, d] of [[setup(), deps(true)], [setup({ collections: 0 }), deps()]]) {
    assert.equal((await start(s, 'copie', d)).error, 'RESTORE_FAILED');
    assert.deepEqual(s.dropped, ['copie']);
  }
});

test('test de restauration : base temporaire supprimée, résultat inscrit, alerte en cas d\'échec', async () => {
  for (const fail of [false, true]) {
    const s = setup();
    await verify(s, deps(fail));
    assert.match(s.dropped[0], /^ologicos_verify_[0-9a-f]{12}$/);
    assert.equal(summary(await backupJobs.get(s.ctx, s.instance.id, s.record.id)).verifyStatus, fail ? 'failed' : 'ok');
    assert.equal(s.events.includes('mongodb-manager.restore-test-failed'), fail);
  }
});

test('mongorestore : sans shell, URI hors des arguments, noms réécrits, échec en code', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ologicos-test-'));
  const seen = [];
  const spawn = (exit) => (cmd, args, opts) => { seen.push({ cmd, args, opts }); const c = new EventEmitter(); c.kill = () => {}; queueMicrotask(() => c.emit('close', exit)); return c; };
  const cfg = setup().instance.config;
  const a = { source: 'ap*p', database: 'copie', file: join(dir, 'archive.gz') };
  try {
    await mongoRestore(cfg, a, { spawn: spawn(0) });
    assert.equal(seen[0].opts.shell, false);
    assert.ok(!seen[0].args.join(' ').includes('secret-mdp'));
    assert.match(await readFile(join(dir, 'c.yml'), 'utf8'), /secret-mdp/);
    assert.ok(seen[0].args.includes('--nsInclude=ap\\*p.*') && seen[0].args.includes('--nsTo=copie.*'));
    assert.equal(await code(mongoRestore(cfg, a, { spawn: spawn(1) })), 'RESTORE_FAILED');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
