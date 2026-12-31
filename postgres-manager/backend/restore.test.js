import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { access } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pgRestore, restoreJobs, startRestore, startVerify, checkNewDbName } from './restore.js';
import { backupJobs, summary } from './backupJobs.js';
import { runBackup } from './backup.js';
import { startDump, resetProbe, pgBin, serverMajor } from './dump.js';

const DATA = Buffer.from('PGDMP contenu');
const SHA = createHash('sha256').update(DATA).digest('hex');
const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };

let n = 0;
function setup({ existing = [], content = DATA, config = {}, dropFails = false } = {}) {
  const instance = { id: `r${++n}`, name: 'PG', config: { host: 'pg1', port: 5432, username: 'u', password: 'p', allowWriteQueries: true, ...config } };
  const record = { id: `b${n}`, instanceId: instance.id, database: 'app', status: 'done', format: 'custom', sha256: SHA, storage: 'file-manager:1', path: '/bk/app.dump', createdAt: new Date().toISOString() };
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
  const sql = [], events = [];
  const query = async (text) => {
    sql.push(text);
    if (text.startsWith('SELECT 1 FROM pg_database')) return { rows: existing.map(() => ({})) };
    if (text.startsWith('DROP') && dropFails) throw Object.assign(new Error('x'), { code: 'PERMISSION' });
    return { rows: [{ n: 3 }] };
  };
  const ctx = {
    db: { forInstance: () => ({ collection }) }, logger: { warn: () => {} },
    events: { emit: (type, payload) => events.push({ type, payload }) },
    connectors: { pg: { withPool: async (_t, fn) => fn({ query }) } },
    storage: { open: async () => ({ read: async () => ({ stream: Readable.from([content]) }), close: async () => {} }) },
  };
  return { ctx, instance, record, sql, events, cols };
}

const files = [];
const deps = (fail) => ({ probe: async () => true, restore: async (_cfg, { file }) => { files.push(file); await access(file); if (fail) throw Object.assign(new Error('x'), { code: 'RESTORE_FAILED' }); } });
const restore = async (s, database = 'copie', d = deps()) => (await startRestore(s.ctx, s.instance, s.record.id, database, { caller: { role: 'admin' }, by: 'ui', deps: d })).done;
const verify = async (s, d = deps()) => { const r = await (await startVerify(s.ctx, s.instance, s.record.id, { caller: { role: 'admin' }, by: 'ui', deps: d })).done; await new Promise((ok) => setImmediate(ok)); return r; };
const ddl = (s) => s.sql.filter((q) => /^(CREATE|DROP)/.test(q));
const gone = async () => assert.rejects(access(files.at(-1)));

test('restauration : nouvelle base créée et conservée, fichier temporaire supprimé', async () => {
  const s = setup();
  const r = await restore(s);
  assert.deepEqual([r.status, r.tables], ['done', 3]);
  assert.deepEqual(ddl(s), ['CREATE DATABASE "copie" TEMPLATE template0']);
  await gone();
});

test('refus : base existante, écriture désactivée, nom invalide, sauvegarde non restaurable', async () => {
  const s = setup({ existing: ['copie'] });
  assert.equal((await restore(s)).error, 'EXISTS');
  assert.deepEqual(ddl(s), [], 'une base existante n\'est jamais touchée');
  assert.equal(await code(restore(setup({ config: { allowWriteQueries: false } }))), 'WRITE_DISABLED');
  for (const name of ['host=evil', 'a"b', 'template1', '-x', '']) assert.throws(() => checkNewDbName(name), { code: 'invalid_input' });
  const old = setup();
  delete old.record.sha256;
  assert.equal(await code(restore(old)), 'NOT_RESTORABLE');
  const plain = setup();
  plain.record.format = 'plain';
  assert.equal(await code(restore(plain)), 'NOT_RESTORABLE');
});

test('fichier altéré : aucune base créée, pg_restore non lancé', async () => {
  const s = setup({ content: Buffer.from('altéré') });
  const calls = files.length;
  assert.equal((await restore(s)).error, 'CHECKSUM_MISMATCH');
  assert.deepEqual(ddl(s), []);
  assert.equal(files.length, calls);
});

test('échec de pg_restore : seule la base créée est supprimée', async () => {
  const s = setup();
  assert.equal((await restore(s, 'copie', deps(true))).error, 'RESTORE_FAILED');
  assert.deepEqual(ddl(s), ['CREATE DATABASE "copie" TEMPLATE template0', 'DROP DATABASE "copie" WITH (FORCE)']);
  await gone();
});

test('test de restauration : base temporaire toujours supprimée, résultat inscrit sur la sauvegarde', async () => {
  for (const fail of [false, true]) {
    const s = setup();
    await verify(s, deps(fail));
    const [create, drop] = ddl(s);
    assert.match(create, /^CREATE DATABASE "ologicos_verify_[0-9a-f]{12}"/);
    assert.match(drop, /^DROP DATABASE "ologicos_verify_[0-9a-f]{12}" WITH \(FORCE\)$/);
    const saved = summary(await backupJobs.get(s.ctx, s.instance.id, s.record.id));
    assert.equal(saved.verifyStatus, fail ? 'failed' : 'ok');
    assert.equal(s.events.some((e) => e.type === 'postgres-manager.restore-test-failed'), fail);
  }
});

test('suppression impossible : la base restante est signalée', async () => {
  const r = await verify(setup({ dropFails: true }));
  assert.match(r.leftover, /^ologicos_verify_/);
});

test('les restaurations ont leur propre historique, hors des sauvegardes', async () => {
  const s = setup();
  await restore(s);
  assert.equal(s.cols.backups.length, 1);
  assert.equal((await restoreJobs.list(s.ctx, s.instance.id))[0].kind, 'restore');
});

const fakeSpawn = (exit, calls = []) => (cmd, args, opts) => { calls.push({ cmd, args, opts }); const c = new EventEmitter(); c.kill = () => {}; queueMicrotask(() => c.emit('close', exit)); return c; };

test('pg_restore : sans shell, mot de passe hors des arguments, échec en code', async () => {
  const calls = [];
  const cfg = { host: 'pg1', username: 'u', password: 'secret-mdp' };
  await pgRestore(cfg, { database: 'copie', file: '/tmp/a.dump' }, { spawn: fakeSpawn(0, calls) });
  assert.equal(calls[0].cmd, 'pg_restore');
  assert.equal(calls[0].opts.shell, false);
  assert.ok(!calls[0].args.includes('secret-mdp'));
  assert.equal(calls[0].opts.env.PGPASSWORD, 'secret-mdp');
  assert.equal(await code(pgRestore(cfg, { database: 'copie', file: '/tmp/a.dump' }, { spawn: fakeSpawn(1) })), 'RESTORE_FAILED');
});

test('sauvegarde : format custom par défaut et empreinte du fichier écrit', async () => {
  const h = { mkdir: async () => {}, write: async (_p, stream) => { for await (const _ of stream) { /* consomme */ } }, remove: async () => {}, close: async () => {} };
  const ctx = { storage: { list: async () => [], open: async () => h } };
  let format;
  const dump = async (_cfg, a) => { format = a.format; return { stream: Readable.from([DATA]), filename: 'a.dump', done: Promise.resolve({ bytes: DATA.length }) }; };
  const r = await runBackup(ctx, { config: {} }, { database: 'app', storage: 's:1' }, {}, { dump });
  assert.deepEqual([format, r.format, r.sha256], ['custom', 'custom', SHA]);
});

test('pg_dump : un nom de base en forme de chaîne de connexion est cité', async () => {
  resetProbe();
  const calls = [];
  const spawn = (cmd, args) => { calls.push(args); const c = new EventEmitter(); c.stdout = Readable.from([]); return c; };
  const d = await startDump({ host: 'pg1', username: 'u', password: 'p' }, { database: "host=evil.lab a'b" }, { spawn, probe: async () => true, timeoutMs: 10 });
  d.stream.on('error', () => {}); // le faux processus ne finit jamais : le délai expire pendant le test, pas après
  const alive = setTimeout(() => {}, 5000); // un vrai pg_dump retient la boucle d'événements ; le faux, non
  await assert.rejects(d.done, { code: 'TIMEOUT' });
  clearTimeout(alive);
  assert.equal(calls[0][calls[0].indexOf('--dbname') + 1], "dbname='host=evil.lab a\\'b'");
  resetProbe();
});

test('binaire : la version du serveur, sinon la plus proche au-dessus, sinon le PATH', async () => {
  const installed = (path) => /\/(14|16|19)\/bin\//.test(path);
  assert.equal(pgBin('pg_restore', 16, installed), '/usr/lib/postgresql/16/bin/pg_restore');
  assert.equal(pgBin('pg_dump', 13, installed), '/usr/lib/postgresql/14/bin/pg_dump');
  assert.equal(pgBin('pg_dump', 20, installed), 'pg_dump');
  assert.equal(pgBin('pg_dump', null, installed), 'pg_dump');
  const ctx = (v) => ({ connectors: { pg: { withPool: async (_t, fn) => fn({ query: async () => ({ rows: [{ v }] }) }) } } });
  assert.equal(await serverMajor(ctx(160004), {}), 16);
  assert.equal(await serverMajor({}, {}), null);
});
