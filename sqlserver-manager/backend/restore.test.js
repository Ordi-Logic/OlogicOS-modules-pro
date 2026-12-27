import test from 'node:test';
import assert from 'node:assert/strict';
import { startRestore, startVerify, checkNewDbName, moveClauses } from './restore.js';
import { backupJobs, summary } from './backupJobs.js';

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

function setup({ existing = false, config = {}, fail = false } = {}) {
  const instance = { id: `ms${++n}`, name: 'MS', config: { host: 'ms1', username: 'u', password: 'p', readOnlyMode: false, ...config } };
  const record = { id: `b${n}`, instanceId: instance.id, database: 'app', status: 'done', location: 'sql-server-local', path: '/var/bk/app.bak', createdAt: new Date().toISOString() };
  const { cols, db } = makeDb(record, instance);
  const sql = [], events = [];
  let present = existing;
  const query = async (text, params) => {
    sql.push({ text, params });
    if (text.includes('sys.databases')) return { rows: present ? [{ x: 1 }] : [] };
    if (text.startsWith('RESTORE FILELISTONLY')) return { rows: [{ LogicalName: "app'data", Type: 'D' }, { LogicalName: 'app_log', Type: 'L' }] };
    if (text.includes('SERVERPROPERTY')) return { rows: [{ data: '/var/opt/mssql/data/', log: '/var/opt/mssql/log/' }] };
    if (text.startsWith('RESTORE DATABASE')) { present = true; if (fail) throw Object.assign(new Error('x'), { number: 3013 }); }
    if (text.startsWith('DROP')) present = false;
    return { rows: [{ n: 4 }] };
  };
  const ctx = { db, logger: { warn: () => {} }, events: { emit: (type) => events.push(type) }, connectors: { mssql: { withPool: async (_t, fn) => fn({ query }) } } };
  return { ctx, instance, record, sql, events, cols };
}

const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const caller = { role: 'admin' };
const start = async (s, database = 'copie', d) => (await startRestore(s.ctx, s.instance, s.record.id, database, { caller, by: 'ui', deps: d })).done;
const verify = async (s, d) => { const r = await (await startVerify(s.ctx, s.instance, s.record.id, { caller, by: 'ui', deps: d })).done; await new Promise((ok) => setImmediate(ok)); return r; };
const writes = (s) => s.sql.map((q) => q.text).filter((q) => /^(RESTORE DATABASE|ALTER|DROP)/.test(q));

test('restauration : fichiers déplacés en paramètres, jamais de REPLACE, base conservée', async () => {
  const s = setup();
  const r = await start(s, 'copie');
  assert.deepEqual([r.status, r.tables], ['done', 4]);
  const q = s.sql.find((x) => x.text.startsWith('RESTORE DATABASE'));
  assert.equal(q.text, 'RESTORE DATABASE [copie] FROM DISK = @source WITH MOVE @name0 TO @path0, MOVE @name1 TO @path1, CHECKSUM, RECOVERY');
  assert.equal(q.params.name0, "app'data");
  assert.match(q.params.path0, /^\/var\/opt\/mssql\/data\/copie_[0-9a-f]{8}_0\.mdf$/);
  assert.match(q.params.path1, /^\/var\/opt\/mssql\/log\/copie_[0-9a-f]{8}_1\.ldf$/);
  assert.equal(writes(s).length, 1);
});

test('refus : base existante, lecture seule, nom invalide, fichier non pris en charge', async () => {
  const s = setup({ existing: true });
  assert.equal((await start(s, 'copie')).error, 'EXISTS');
  assert.deepEqual(writes(s), [], 'une base existante n\'est jamais touchée');
  assert.equal(await code(start(setup({ config: { readOnlyMode: true } }), 'copie')), 'read_only');
  for (const name of ['master', 'a]b', "a'b", '']) assert.throws(() => checkNewDbName(name), { code: 'invalid_input' });
  assert.throws(() => moveClauses([{ LogicalName: 'fs', Type: 'S' }], 'x', {}), { code: 'NOT_RESTORABLE' });
});

test('échec : la base à moitié restaurée est supprimée', async () => {
  const s = setup({ fail: true });
  assert.equal((await start(s, 'copie')).error, 'RESTORE_FAILED');
  assert.equal(writes(s).at(-1), 'DROP DATABASE [copie]');
});

test('test de restauration : base temporaire supprimée, résultat inscrit, alerte en cas d\'échec', async () => {
  for (const fail of [false, true]) {
    const s = setup({ fail });
    await verify(s);
    assert.match(writes(s).at(-1), /^DROP DATABASE \[ologicos_verify_[0-9a-f]{12}\]$/);
    assert.equal(summary(await backupJobs.get(s.ctx, s.instance.id, s.record.id)).verifyStatus, fail ? 'failed' : 'ok');
    assert.equal(s.events.includes('sqlserver-manager.restore-test-failed'), fail);
  }
});
