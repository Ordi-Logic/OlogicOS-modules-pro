// Vrai chargeur : manifeste accepté, routes montées, et appels du plan conformes aux schémas réels des outils des
// autres modules (ignorés si leur édition n'est pas présente dans le dépôt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';

const ROOTS = ['modules', 'modules-homelab', 'modules-pro'];
const present = ['network-scanner', 'proxmox-ve', 'linux-host-monitor', 'windows', 'truenas'].every((id) => ROOTS.some((r) => existsSync(new URL(`../../../${r}/${id}/module.json`, import.meta.url))));

function fakeDb() {
  const cols = new Map();
  const collection = (name) => {
    const docs = cols.get(name) ?? cols.set(name, []).get(name);
    const match = (d, f = {}) => Object.entries(f).every(([k, v]) => d[k] === v);
    const cursor = (list) => ({ sort: () => cursor(list), limit: () => cursor(list), toArray: async () => structuredClone(list) });
    return {
      collectionName: name,
      findOne: async (f) => structuredClone(docs.find((d) => match(d, f)) ?? null),
      find: (f) => cursor(docs.filter((d) => match(d, f))),
      insertOne: async (d) => { docs.push(structuredClone(d)); },
      updateOne: async (f, { $set }) => { const d = docs.find((x) => match(x, f)); if (d) Object.assign(d, structuredClone($set)); else docs.push(structuredClone({ ...f, ...$set })); },
      deleteMany: async () => {}, createIndex: async () => {},
    };
  };
  return { collection, listCollections: () => ({ toArray: async () => [] }) };
}

// Deux passes : la licence Community limite à 5 instances.
for (const [title, others] of [['Linux, Windows', ['linux', 'windows']], ['TrueNAS, Linux', ['truenas', 'linux']]]) test(`loader réel : plan ${title} armé après contrôle des outils réels, simulé`, { skip: !present }, async (t) => {
  const repos = memoryRepos();
  await repos.users.create({ email: 'admin@x.io', passwordHash: await hashPassword('correct-horse'), role: 'admin' });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', SCHEDULER_ENABLED: 'false' });
  const app = await buildServer({ withDb: false, repos, db: fakeDb(), config, crypto: createCrypto({ masterKey: 'e'.repeat(64) }), connectorOverrides: { nut: { listUps: async () => [{ name: 'ups' }], listVars: async () => ({ 'ups.status': 'OL', 'battery.charge': '100' }) } } });
  t.after(() => app.close());
  const token = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@x.io', password: 'correct-horse' } })).json().accessToken;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  const mk = async (moduleId, cfg) => {
    const r = await req('POST', '/api/instances', { moduleId, name: moduleId, config: { instanceName: moduleId, ...cfg } });
    assert.equal(r.statusCode, 201, `${moduleId}: ${r.body}`);
    return r.json().id;
  };
  const ups = await mk('ups', { source: 'nut', host: '192.168.1.5' });
  const CONFIG = {
    linux: ['linux-host-monitor', { host: '192.168.1.20', username: 'root', password: 'p', authType: 'password' }],
    windows: ['windows', { host: '192.168.1.21', username: 'a', password: 'p' }],
    truenas: ['truenas', { baseUrl: 'https://192.168.1.22', apiKey: 'k' }],
  };
  const ids = {};
  for (const kind of others) ids[kind] = await mk(...CONFIG[kind]);
  const pve = await mk('proxmox-ve', { host: '192.168.1.23', apiTokenId: 'a@pam!b', apiTokenSecret: 's' });
  const scan = await mk('network-scanner', { ipRanges: '192.168.1.0/24' });

  const at = (path) => `/api/modules/ups/instances/${ups}${path}`;
  assert.equal((await req('POST', at('/check'))).json().status, 'ok');
  const wake = { ip: '192.168.1.20', scannerInstanceId: scan };
  const plan = { triggers: { onBatterySec: 300, lowBattery: true }, wake: { enabled: true, minCharge: 30, stableSec: 60 }, steps: [{ timeoutSec: 120, targets: [
    { kind: 'proxmox-guest', instanceId: pve, node: 'pve', guestType: 'qemu', vmid: 100, label: 'vm' },
    ...others.map((kind) => ({ kind, instanceId: ids[kind], label: kind, ...(kind === 'linux' ? { confirmName: 'linux-host-monitor' } : {}), ...wake })),
    { kind: 'proxmox-node', instanceId: pve, node: 'pve', label: 'node', ...wake },
  ] }] };
  const saved = await req('PUT', at('/plan'), plan);
  assert.equal(saved.statusCode, 200, saved.body);
  const armed = await req('POST', at('/arm'), { armed: true });
  assert.equal(armed.statusCode, 200, armed.body);
  const run = await req('POST', at('/run'), { simulate: true });
  assert.equal(run.statusCode, 200, run.body);
  assert.equal(run.json().simulate, true);
});
