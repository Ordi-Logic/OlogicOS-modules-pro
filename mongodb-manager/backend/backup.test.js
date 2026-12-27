import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable, PassThrough } from 'node:stream';
import { runBackup, checkDir } from './backup.js';

const mkCtx = ({ writeFails = false } = {}) => {
  const calls = { removed: [], closed: 0, written: null, mkdir: [] };
  const h = {
    mkdir: async (d) => { calls.mkdir.push(d); },
    write: async (p, stream) => { calls.written = p; for await (const _ of stream) { /* consomme */ } if (writeFails) throw new Error('x'); },
    remove: async (p) => { calls.removed.push(p); },
    close: async () => { calls.closed++; },
  };
  return { calls, ctx: { storage: { list: async () => [{ ref: 'file-manager:1', name: 'NAS' }], open: async () => h }, signal: undefined } };
};
const okDump = async () => ({ stream: Readable.from([Buffer.from('abc')]), filename: 'db-2026.sql.gz', done: Promise.resolve({ bytes: 3 }) });
const caller = { role: 'admin', ai: true };

test('checkDir refuse les chemins relatifs et ..', () => {
  assert.equal(checkDir('/a/b/'), '/a/b');
  assert.throws(() => checkDir('a'));
  assert.throws(() => checkDir('/a/../b'));
});

test('succès : écrit dans le dépôt par nom et dossier par défaut', async () => {
  const { ctx, calls } = mkCtx();
  const r = await runBackup(ctx, { config: { backupStorage: 'NAS', backupPath: '/bk' } }, { database: 'db' }, caller, { dump: okDump });
  assert.deepEqual([r.storage, r.path, r.bytes], ['file-manager:1', '/bk/db-2026.sql.gz', 3]);
  assert.equal(calls.closed, 1);
});

test('sans dépôt : NO_STORAGE', async () => {
  const { ctx } = mkCtx();
  await assert.rejects(runBackup(ctx, { config: {} }, { database: 'db' }, caller, { dump: okDump }), { code: 'NO_STORAGE' });
});

test('échec du dump : le code du processus prime et le fichier partiel est supprimé', async () => {
  const { ctx, calls } = mkCtx();
  const bad = async () => ({ stream: Readable.from([Buffer.from('a')]), filename: 'f.sql.gz', done: Promise.reject(Object.assign(new Error('e'), { code: 'TOO_LARGE' })) });
  await assert.rejects(runBackup(ctx, { config: {} }, { database: 'db', storage: 'file-manager:1' }, caller, { dump: bad }), { code: 'TOO_LARGE' });
  assert.deepEqual(calls.removed, ['/f.sql.gz']);
  assert.equal(calls.closed, 1);
});

import { splitUri, startDump } from './dump.js';
import { EventEmitter } from 'node:events';

test('splitUri déplace la base de l\'URI en authSource', () => {
  assert.equal(splitUri('mongodb://u:p@h1:27017,h2/admin?replicaSet=rs'), 'mongodb://u:p@h1:27017,h2/?replicaSet=rs&authSource=admin');
  assert.equal(splitUri('mongodb://u:p@h/?authSource=x'), 'mongodb://u:p@h/?authSource=x');
  assert.throws(() => splitUri('http://x'));
});

test('startDump : mot de passe absent de argv, sonde absente → UNAVAILABLE', async () => {
  await assert.rejects(startDump({ connectionUri: 'mongodb://u:SECRET@h/' }, { database: 'app' }, { probe: async () => false }), { code: 'UNAVAILABLE' });
  let argv;
  const spawn = (_bin, args) => { argv = args; const c = new EventEmitter(); c.stdout = Readable.from([Buffer.from('x')]); setImmediate(() => c.emit('close', 0)); return c; };
  const d = await startDump({ connectionUri: 'mongodb://u:SECRET@h/' }, { database: 'app' }, { spawn, probe: async () => true });
  for await (const _ of d.stream) { /* consomme */ }
  assert.deepEqual(await d.done, { bytes: 1 });
  assert.ok(!argv.join(' ').includes('SECRET'));
  assert.ok(argv.includes('--archive') && argv.includes('app'));
});

test('dump en échec avant la lecture du flux (dossier en cours de création) : erreur rendue, sans crash du processus', async () => {
  const stream = new PassThrough();
  stream.on('error', () => {}); // comme startDump
  const done = Promise.reject(Object.assign(new Error('error'), { code: 'error' }));
  done.catch(() => {});
  const handle = {
    mkdir: async () => { stream.destroy(new Error('error')); await new Promise(setImmediate); },
    write: async (_path, source) => { for await (const chunk of source) void chunk; },
    remove: async () => {}, close: async () => {},
  };
  const ctx = { storage: { list: async () => [{ ref: 'r', name: 'r' }], open: async () => handle } };
  await assert.rejects(runBackup(ctx, { config: {} }, { database: 'db', storage: 'r', path: '/d' }, {}, { dump: async () => ({ stream, filename: 'f', done }) }), { code: 'error' });
});
