import test from 'node:test';
import assert from 'node:assert/strict';
import { recordBackupEvent, resetPlatform, mayShow } from '../backend/platform.js';
import { collect } from '../backend/collect.js';
import { stateOf, forget } from '../backend/state.js';

function memDb() {
  const cols = new Map();
  const match = (d, f) => Object.entries(f).every(([k, v]) => (v && typeof v === 'object' && '$gte' in v ? d[k] >= v.$gte : d[k] === v));
  const collection = (iid, name) => {
    const rows = cols.get(name) ?? cols.set(name, []).get(name);
    const mine = (f = {}) => rows.filter((d) => d.instanceId === iid && match(d, f));
    const drop = (list) => { for (const d of list) rows.splice(rows.indexOf(d), 1); return { deletedCount: list.length }; };
    return {
      find: (f, o) => ({ toArray: async () => mine(f).slice(0, o?.limit ?? 1e9).map((x) => ({ ...x })) }),
      findOne: async (f) => mine(f)[0] ?? null,
      insertOne: async (d) => { rows.push({ ...d, instanceId: iid }); },
      insertMany: async (ds) => { for (const d of ds) rows.push({ ...d, instanceId: iid }); },
      updateOne: async (f, u, o) => { const d = mine(f)[0]; if (d) Object.assign(d, u.$set); else if (o?.upsert) rows.push({ ...f, ...u.$set, instanceId: iid }); },
      deleteOne: async (f) => drop(mine(f).slice(0, 1)),
      deleteMany: async (f) => drop(mine(f)),
    };
  };
  return { forInstance: (iid) => ({ collection: (n) => collection(iid, n) }) };
}
function mkCtx() {
  const events = [];
  return { events, ctx: { db: memDb(), logger: { warn() {} }, events: { emit: (type, payload, o) => events.push({ type, payload, ...o }) } } };
}
const H = 3_600_000;
const event = (kind, extra = {}, ago = 0) => ({ type: `postgres-manager.backup-${kind}`, instanceId: 'pg1', payload: { database: 'app', instanceName: 'PG', visibility: 'shared', ownerId: null, at: new Date(Date.now() - ago).toISOString(), ...extra } });
const monitor = (id, extra = {}) => { forget(id); return { id, name: 'Suivi', ownerId: null, visibility: 'shared', config: { providerType: 'ologicos', maxBackupAgeHours: 26 }, ...extra }; };
const assets = (id) => stateOf(id).snapshot.assets;

test('sauvegarde réussie puis échec : un actif « base », dernier succès conservé, pas de seconde alerte d’échec', async () => {
  resetPlatform();
  const { ctx, events } = mkCtx();
  const m = monitor('m1');
  recordBackupEvent(event('finished', { bytes: 42 }, H));
  await collect(m, ctx, { force: true });
  assert.equal(assets('m1')[0].state, 'healthy');
  assert.equal(assets('m1')[0].name, 'PG / app');
  recordBackupEvent(event('failed', { error: 'CONNECT' }));
  await collect(m, ctx); // sans `force` : une nouveauté suffit à relancer la collecte
  assert.equal(assets('m1')[0].state, 'failed');
  assert.equal(assets('m1')[0].sizeBytes, 42);
  assert.equal(events.filter((e) => e.type === 'backup-monitor.job-failed').length, 0);
});

test('au-delà du RPO : obsolète', async () => {
  resetPlatform();
  const { ctx } = mkCtx();
  recordBackupEvent(event('finished', {}, 30 * H));
  await collect(monitor('m2'), ctx, { force: true });
  assert.equal(assets('m2')[0].state, 'stale');
});

test('source privée : visible seulement dans un moniteur privé du même propriétaire', () => {
  const origin = { sourceShared: false, sourceOwnerId: 'alice' };
  assert.equal(mayShow({ visibility: 'shared', ownerId: 'alice' }, origin), false);
  assert.equal(mayShow({ visibility: 'private', ownerId: 'bob' }, origin), false);
  assert.equal(mayShow({ visibility: 'private', ownerId: 'alice' }, origin), true);
  assert.equal(mayShow({ visibility: 'private', ownerId: null }, origin), true);
});

test('moniteur devenu partagé : la base privée et son historique disparaissent', async () => {
  resetPlatform();
  const { ctx } = mkCtx();
  const m = monitor('m3', { visibility: 'private', ownerId: 'alice' });
  recordBackupEvent(event('finished', { visibility: 'private', ownerId: 'alice' }));
  await collect(m, ctx, { force: true });
  assert.equal(assets('m3').length, 1);
  await collect({ ...m, visibility: 'shared' }, ctx, { force: true });
  assert.equal(assets('m3').length, 0);
  assert.equal(stateOf('m3').snapshot.jobs.length, 0);
});

test('les autres événements sont ignorés', async () => {
  resetPlatform();
  const { ctx } = mkCtx();
  recordBackupEvent({ type: 'postgres-manager.action', instanceId: 'pg1', payload: { database: 'app' } });
  recordBackupEvent({ type: 'postgres-manager.backup-finished', instanceId: 'pg1', payload: {} });
  await collect(monitor('m4'), ctx, { force: true });
  assert.equal(assets('m4').length, 0);
});
