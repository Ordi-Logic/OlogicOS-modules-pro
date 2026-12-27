import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { access } from 'node:fs/promises';
import { Readable, Writable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { mysqlRestore, startRestore, startVerify, checkNewDbName } from './restore.js';
import { backupJobs, summary } from './backupJobs.js';

const dumpOf = (text) => gzipSync(Buffer.from(text));
const DATA = dumpOf("CREATE TABLE `t` (a text);\nINSERT INTO `t` VALUES ('x\\nUSE `autre`');\n");
const shaOf = (b) => createHash('sha256').update(b).digest('hex');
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

function setup({ existing = false, content = DATA, sha = shaOf(content), config = {} } = {}) {
  const instance = { id: `my${++n}`, name: 'MY', config: { host: 'my1', port: 3306, username: 'u', password: 'p', allowWriteQueries: true, ...config } };
  const record = { id: `b${n}`, instanceId: instance.id, database: 'app', status: 'done', format: 'sql', sha256: sha, storage: 'file-manager:1', path: '/bk/app.sql.gz', createdAt: new Date().toISOString() };
  const { cols, db } = makeDb(record, instance);
  const sql = [], events = [];
  const query = async (text) => {
    sql.push(text);
    if (text.startsWith('SELECT VERSION')) return { rows: [{ version: '11.4.2-MariaDB', flavor: 'mariadb.org' }] };
    if (text.includes('SCHEMATA')) return { rows: existing ? [{}] : [] };
    if (text.includes('EVENTS')) return { rows: [{ name: 'purge' }] };
    return { rows: [{ n: 3 }] };
  };
  const ctx = { db, logger: { warn: () => {} }, events: { emit: (type) => events.push(type) },
    connectors: { mysql: { withPool: async (_t, fn) => fn({ query }) } },
    storage: { open: async () => ({ read: async () => ({ stream: Readable.from([content]) }), close: async () => {} }) } };
  return { ctx, instance, record, sql, events, cols };
}

const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const caller = { role: 'admin' };
const start = async (s, database = 'copie', d) => (await startRestore(s.ctx, s.instance, s.record.id, database, { caller, by: 'ui', deps: d })).done;
const verify = async (s, d) => { const r = await (await startVerify(s.ctx, s.instance, s.record.id, { caller, by: 'ui', deps: d })).done; await new Promise((ok) => setImmediate(ok)); return r; };
const files = [];
const deps = (fail) => ({ pick: async () => 'mariadb', restore: async (_cfg, { file }) => { files.push(file); await access(file); if (fail) throw Object.assign(new Error('x'), { code: 'RESTORE_FAILED' }); } });
const ddl = (s) => s.sql.filter((q) => /^(CREATE|DROP|ALTER)/.test(q));

test('restauration : base créée et conservée, événements désactivés, fichier temporaire supprimé', async () => {
  const s = setup();
  const r = await start(s, 'copie', deps());
  assert.deepEqual([r.status, r.tables], ['done', 3], 'une donnée contenant « USE » ne bloque pas');
  assert.deepEqual(ddl(s), ['CREATE DATABASE `copie`', 'ALTER EVENT `copie`.`purge` DISABLE']);
  await assert.rejects(access(files.at(-1)));
});

test('refus : base existante, écriture désactivée, nom invalide ou système, sauvegarde sans empreinte', async () => {
  const s = setup({ existing: true });
  assert.equal((await start(s, 'copie', deps())).error, 'EXISTS');
  assert.deepEqual(ddl(s), []);
  assert.equal(await code(start(setup({ config: { allowWriteQueries: false } }), 'copie', deps())), 'WRITE_DISABLED');
  for (const name of ['a`b', 'mysql', 'SYS', '-x', 'a.b', '']) assert.throws(() => checkNewDbName(name), { code: 'invalid_input' });
  const old = setup();
  delete old.record.sha256;
  assert.equal(await code(start(old, 'copie', deps())), 'NOT_RESTORABLE');
});

test('fichier altéré ou visant une autre base : rien n\'est créé', async () => {
  const altered = setup({ sha: 'f'.repeat(64) });
  assert.equal((await start(altered, 'copie', deps())).error, 'CHECKSUM_MISMATCH');
  assert.deepEqual(ddl(altered), []);
  for (const bad of ['USE `prod`;\n', 'x;\nDROP DATABASE `prod`;\n', 'SET @@GLOBAL.GTID_PURGED=\'a\';\n']) {
    const s = setup({ content: dumpOf(bad) });
    assert.equal((await start(s, 'copie', deps())).error, 'NOT_RESTORABLE', bad);
    assert.deepEqual(ddl(s), []);
  }
});

test('échec : la base créée est supprimée', async () => {
  const s = setup();
  assert.equal((await start(s, 'copie', deps(true))).error, 'RESTORE_FAILED');
  assert.deepEqual(ddl(s), ['CREATE DATABASE `copie`', 'DROP DATABASE `copie`']);
});

test('test de restauration : base temporaire supprimée, résultat inscrit, alerte en cas d\'échec', async () => {
  for (const fail of [false, true]) {
    const s = setup();
    await verify(s, deps(fail));
    assert.match(ddl(s).at(-1), /^DROP DATABASE `ologicos_verify_[0-9a-f]{12}`$/);
    assert.equal(summary(await backupJobs.get(s.ctx, s.instance.id, s.record.id)).verifyStatus, fail ? 'failed' : 'ok');
    assert.equal(s.events.includes('mysql-manager.restore-test-failed'), fail);
  }
});

test('client : mode binaire, sans shell, mot de passe hors des arguments, échec en code', async () => {
  const s = setup();
  const file = `${process.env.TMPDIR ?? '/tmp'}/ologicos-test-${process.pid}.sql.gz`;
  const { writeFile, rm } = await import('node:fs/promises');
  await writeFile(file, DATA);
  const calls = [];
  const spawn = (exit) => (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const c = new EventEmitter(); c.kill = () => {};
    c.stdin = new Writable({ write(_c, _e, cb) { cb(); }, final(cb) { cb(); queueMicrotask(() => c.emit('close', exit)); } });
    return c;
  };
  const cfg = { ...s.instance.config, password: 'secret-mdp' };
  try {
    await mysqlRestore(cfg, { database: 'copie', file, bin: 'mariadb' }, { spawn: spawn(0) });
    assert.ok(calls[0].args.includes('--binary-mode'));
    assert.equal(calls[0].opts.shell, false);
    assert.ok(!calls[0].args.includes('secret-mdp'));
    assert.equal(calls[0].opts.env.MYSQL_PWD, 'secret-mdp');
    assert.equal(await code(mysqlRestore(cfg, { database: 'copie', file, bin: 'mariadb' }, { spawn: spawn(1) })), 'RESTORE_FAILED');
  } finally { await rm(file, { force: true }); }
});
