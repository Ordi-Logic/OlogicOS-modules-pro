// Module grafana : chargé par le loader réel, face à un faux serveur Grafana HTTP.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { baseUrlOf } from '../backend/client.js';
import { transitions } from '../backend/collect.js';
import * as V from '../backend/validate.js';
import * as S from '../backend/server.js';

const ROOT = 'root-key-0123456789-abcdefghij';
const TOKEN = 'glsa_very-secret-service-token';
const ADMIN_PW = 'very-secret-admin-password';
const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

async function fakeGrafana() {
  const world = { calls: [], health: { ds1: [200, { status: 'OK' }], ds2: [400, { status: 'ERROR', message: 'secret-detail' }] } };
  const ds = (uid, name, extra) => ({ uid, name, type: 'prometheus', url: 'http://user:pw@prom:9090', secureJsonFields: {}, ...extra });
  const s = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const auth = req.headers.authorization ?? '';
      const m = `${req.method} ${url.pathname.replace(/^\/grafana/, '')}`;
      world.calls.push({ m, auth, body: raw ? JSON.parse(raw) : null, headers: req.headers });
      const send = (code, data) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data)); };
      if (m === 'GET /api/health') return send(200, { database: 'ok', version: '11.4.0' });
      const admin = auth === `Basic ${Buffer.from(`root:${ADMIN_PW}`).toString('base64')}`;
      if (!admin && auth !== `Bearer ${TOKEN}`) return send(401, { message: 'Unauthorized' });
      if (m === 'GET /api/org') return send(200, { id: 1, name: 'Main Org.' });
      if (m === 'GET /api/datasources') return send(200, [ds('ds1', 'Prom'), ds('ds2', 'Loki')]);
      const h = /^GET \/api\/datasources\/uid\/(\w+)\/health$/.exec(m);
      if (h) return send(...world.health[h[1]]);
      if (m === 'GET /api/datasources/uid/ds1') return send(200, ds('ds1', 'Prom', { secureJsonFields: { password: true }, jsonData: { a: 1 } }));
      if (m === 'PUT /api/datasources/uid/ds1') return send(200, {});
      if (m === 'GET /api/alertmanager/grafana/api/v2/alerts') return send(200, [{ fingerprint: 'f1', labels: { alertname: 'CPU', __private: 'x' }, annotations: { summary: 'hot' }, startsAt: '2026-01-01T00:00:00Z' }]);
      if (m === 'GET /api/search') return send(200, [{ uid: 'abc', title: 'Home', url: '/grafana/d/abc/home' }]);
      if (m === 'GET /api/dashboards/uid/abc') return send(200, { meta: { folderUid: '' }, dashboard: { id: 7, uid: 'abc', title: 'Home' } });
      if (m === 'POST /api/dashboards/db') return send(200, { uid: 'abc' });
      if (m === 'GET /api/v1/provisioning/contact-points') return send(200, [{ uid: 'c1', name: 'Mail', type: 'email', settings: { password: 'secret-detail' } }]);
      if (m === 'GET /api/v1/provisioning/alert-rules/r1') return send(200, { uid: 'r1', title: 'CPU', provenance: '' });
      if (m === 'PUT /api/v1/provisioning/alert-rules/r1') return send(200, {});
      if (m === 'GET /api/v1/provisioning/alert-rules/r2') return send(200, { uid: 'r2', provenance: 'file' });
      if (m === 'GET /api/org/users') return send(200, [{ userId: 2, login: 'bob', email: 'bob@x.io', role: 'Viewer' }]);
      if (m === 'GET /api/users/1') return send(200, { id: 1, login: 'root' });
      if (m === 'POST /api/serviceaccounts/3/tokens') return send(200, { key: 'glsa_new' });
      return send(404, { message: 'not found' });
    });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  cleanups.push(() => new Promise((r) => { s.closeAllConnections?.(); s.close(r); }));
  return { port: s.address().port, world };
}

async function setup(extra = {}) {
  const grafana = await fakeGrafana();
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  for (const role of ['admin', 'operator', 'viewer']) await repos.users.create({ email: `${role}@x.io`, passwordHash: pw, role });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', MCP_API_KEY: ROOT, SCHEDULER_ENABLED: 'false' });
  const app = await buildServer({ withDb: false, repos, config, crypto: createCrypto({ masterKey: 'e'.repeat(64) }) });
  await app.listen({ host: '127.0.0.1', port: 0 });
  cleanups.push(() => app.close());
  const login = async (role) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@x.io`, password: 'correct-horse' } })).json().accessToken}` });
  const [admin, operator, viewer] = [await login('admin'), await login('operator'), await login('viewer')];
  const created = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId: 'grafana', name: 'G', config: { instanceName: 'G', baseUrl: `http://127.0.0.1:${grafana.port}/grafana`, apiToken: TOKEN, ...extra } } });
  assert.equal(created.statusCode, 201, created.body);
  assert.ok(!created.body.includes(TOKEN) && !created.body.includes(ADMIN_PW));
  const inst = created.json();
  const call = (method, path, headers = admin, payload) => app.inject({ method, url: `/api/modules/grafana/instances/${inst.id}${path}`, headers, payload });
  const client = async () => {
    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.server.address().port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${ROOT}` } } }));
    cleanups.push(() => c.close());
    return c;
  };
  return { app, inst, call, client, admin, operator, viewer, ...grafana };
}

test('validation : identifiants et URL de base', () => {
  assert.equal(V.uid('abc-_9'), 'abc-_9');
  for (const bad of ['../x', 'a/b', '', 'x'.repeat(65)]) assert.throws(() => V.uid(bad), { code: 'invalid_input' }, bad);
  assert.throws(() => V.unit('a; rm -rf /'), { code: 'invalid_input' });
  assert.equal(baseUrlOf({ baseUrl: 'https://h/grafana/' }), 'https://h/grafana/');
  for (const bad of ['ftp://x', 'http://u:p@x', 'http://x/?a=1', '']) assert.throws(() => baseUrlOf({ baseUrl: bad }), { code: 'invalid_target' }, bad);
});

test('transitions : une alerte par entité, rétablissements, section indisponible conservée', () => {
  const snap = (over) => ({ status: 'ok', unavailable: [], datasources: [{ uid: 'a', name: 'A', health: 'error' }], alerts: [{ fingerprint: 'f', name: 'CPU' }], ...over });
  const first = transitions(null, snap());
  assert.deepEqual(first.events.map((e) => e.type), ['grafana.datasource.unhealthy', 'grafana.alert.firing']);
  assert.deepEqual(transitions(first.memory, snap()).events, []);
  const down = transitions(first.memory, { status: 'down', error: 'CONNECT', unavailable: [], datasources: [], alerts: [] });
  assert.deepEqual(down.events.map((e) => e.type), ['grafana.server.offline']);
  const back = transitions(down.memory, snap({ datasources: [], alerts: [], unavailable: [{ section: 'alerts' }] }));
  assert.deepEqual(back.events.map((e) => e.type), ['grafana.server.recovered', 'grafana.datasource.recovered']);
  assert.deepEqual(back.memory.firing, { f: 'CPU' });
});

test('collecte et lectures : santé, sources, aucun secret rendu', async () => {
  const { call, viewer, operator, world } = await setup();
  const r = await call('POST', '/refresh', operator, {});
  assert.equal(r.statusCode, 200, r.body);
  const s = r.json().snapshot;
  assert.equal(s.status, 'degraded');
  assert.equal(s.version, '11.4.0');
  assert.deepEqual(s.datasources.map((d) => d.health), ['ok', 'error']);
  assert.deepEqual([s.counts.firing, s.counts.unhealthy, s.counts.dashboards], [1, 1, 1]);
  assert.ok(!r.body.includes('secret-detail') && !r.body.includes('user:pw') && !r.body.includes(TOKEN) && !r.body.includes('__private'));
  const dash = (await call('GET', '/dashboards', viewer)).json().dashboards[0];
  assert.match(dash.url, /\/grafana\/d\/abc\/home$/);
  const contacts = await call('GET', '/contact-points', viewer);
  assert.deepEqual(contacts.json().contactPoints, [{ uid: 'c1', name: 'Mail', type: 'email' }]);
  assert.equal((await call('GET', '/dashboards/abc/export', viewer)).json().export.dashboard.id, null);
  assert.ok(world.calls.some((c) => c.auth === `Bearer ${TOKEN}`));
});

test('rôles : viewer en lecture, administration réservée à admin', async () => {
  const { call, viewer, operator } = await setup();
  const dashboard = { title: 'x' };
  assert.equal((await call('POST', '/dashboards', viewer, { dashboard })).statusCode, 403);
  assert.equal((await call('POST', '/dashboards', operator, { dashboard })).statusCode, 200);
  for (const path of ['/users', '/service-accounts', '/orgs', '/plugins']) assert.equal((await call('GET', path, operator)).statusCode, 403, path);
  assert.equal((await call('GET', '/server/logs', viewer)).statusCode, 403);
  assert.equal((await call('GET', '/users')).json().users[0].login, 'bob');
});

test('écritures : import, règles, source de données, jeton', async () => {
  const { call, world } = await setup();
  assert.equal((await call('POST', '/dashboards', undefined, { dashboard: { title: 'x', __inputs: [{}] } })).json().message, 'inputs_unsupported');
  assert.equal((await call('POST', '/alert-rules/r1/pause', undefined, { paused: true })).statusCode, 200);
  const put = world.calls.find((c) => c.m === 'PUT /api/v1/provisioning/alert-rules/r1');
  assert.equal(put.body.isPaused, true);
  assert.equal(put.headers['x-disable-provenance'], 'true');
  assert.equal((await call('POST', '/alert-rules/r2/pause', undefined, { paused: true })).json().message, 'provisioned');
  // Changer l'adresse sans ressaisir le secret est refusé.
  assert.equal((await call('PUT', '/datasources/ds1', undefined, { url: 'http://evil:9090' })).json().message, 'secret_required');
  assert.equal((await call('PUT', '/datasources/ds1', undefined, { url: 'http://other:9090', secret: 'pw2', jsonData: { b: 2 } })).statusCode, 200);
  const upd = world.calls.find((c) => c.m === 'PUT /api/datasources/uid/ds1').body;
  assert.deepEqual([upd.secureJsonData, upd.jsonData, upd.secureJsonFields], [{ password: 'pw2' }, { a: 1, b: 2 }, undefined]);
  assert.equal((await call('POST', '/service-accounts/3/tokens', undefined, { name: 't' })).json().token, 'glsa_new');
  assert.equal((await call('GET', '/orgs')).json().message, 'ADMIN_REQUIRED');
});

test('compte administrateur : basic, protection de soi-même ; jeton refusé = 502, jamais 401', async () => {
  const { call } = await setup({ adminUser: 'root', adminPassword: ADMIN_PW });
  assert.equal((await call('DELETE', '/users/1')).json().message, 'self');
  const bad = await setup({ apiToken: 'wrong' });
  const r = await bad.call('GET', '/datasources');
  assert.deepEqual([r.statusCode, r.json().message], [502, 'AUTH']);
  const snap = (await bad.call('POST', '/refresh', undefined, {})).json().snapshot;
  assert.deepEqual([snap.status, snap.error], ['down', 'AUTH']);
});

test('test de connexion : le jeton stocké ne part pas vers une autre adresse', async () => {
  const { app, admin, inst, port, world } = await setup();
  const post = (payload) => app.inject({ method: 'POST', url: '/api/modules/grafana/test-connection', headers: admin, payload }).then((r) => r.json());
  assert.deepEqual(await post({ instanceId: inst.id, baseUrl: `http://127.0.0.1:${port}/grafana` }), { ok: true, version: '11.4.0', org: 'Main Org.', admin: null });
  const before = world.calls.length;
  assert.deepEqual(await post({ instanceId: inst.id, baseUrl: `http://127.0.0.1:${port}/other` }), { ok: false, error: 'token_required' });
  assert.equal(world.calls.length, before);
});

test('serveur associé : droits de l’appelant transmis aux outils des autres modules', async () => {
  const store = new Map();
  const collection = () => ({
    findOne: async ({ key }) => store.get(key) ?? null,
    updateOne: async ({ key }, { $set }) => { store.set(key, $set); },
    deleteMany: async ({ key }) => { store.delete(key); },
  });
  const calls = [];
  const ctx = {
    db: { forInstance: () => ({ collection }) },
    mcp: { callTool: async (tool, args, who) => {
      calls.push({ tool, args, who });
      if (tool === 'ologicos_list_instances') return { found: true, value: [{ instanceId: 'd1' }] };
      if (tool === 'docker_manager_list_containers') return { found: true, value: { containers: [{ name: 'grafana', state: 'running', status: 'Up', image: 'grafana/grafana-oss:11' }] } };
      return { found: true, value: { ok: true, lines: ['l1'] } };
    } },
  };
  const who = { actor: 'op', userId: 'u1', role: 'operator', modules: ['grafana', 'docker-manager'] };
  await assert.rejects(S.serverStatus(ctx, 'i', who), { code: 'NOT_LINKED' });
  await assert.rejects(S.setLink(ctx, 'i', { kind: 'docker', targetInstanceId: 'other', name: 'grafana' }, who), { code: 'TARGET_NOT_FOUND' });
  await S.setLink(ctx, 'i', { kind: 'docker', targetInstanceId: 'd1', name: 'grafana' }, who);
  assert.equal((await S.serverStatus(ctx, 'i', who)).state, 'running');
  assert.equal((await S.serverLogs(ctx, 'i', who)).text, 'l1');
  await S.serverControl(ctx, 'i', who, 'restart');
  assert.deepEqual(calls.at(-1), { tool: 'docker_manager_control_container', args: { instanceId: 'd1', containerIdOrName: 'grafana', action: 'restart' }, who });
  await S.setLink(ctx, 'i', { kind: 'linux', targetInstanceId: 'd1', name: '' }, who);
  assert.equal((await S.getLink(ctx, 'i')).name, 'grafana-server');
  await assert.rejects(S.serverControl(ctx, 'i', who, 'stop'), { code: 'unsupported_action' });
  await S.setLink(ctx, 'i', null, who);
  assert.equal(await S.getLink(ctx, 'i'), null);
});

test('MCP : outils chargés, lecture sans secret, administration refusée à une clé API', async () => {
  const { client, inst } = await setup();
  const c = await client();
  const names = (await c.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes('grafana_get_status') && names.includes('grafana_server_control'));
  assert.ok(!names.includes('grafana_delete_user'));
  const r = await c.callTool({ name: 'grafana_get_status', arguments: { instanceId: inst.id } });
  const out = JSON.parse(r.content[0].text);
  assert.deepEqual([out.status, out.unhealthyDatasources], ['degraded', ['Loki']]);
});
