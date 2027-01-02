// Module gitea : chargé par le loader réel, face à une fausse API Gitea (connecteur REST substitué) et une base en mémoire.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { createClient, baseUrlOf, featuresOf, mapError, setThrottle } from '../backend/client.js';

setThrottle(0);
const ROOT = 'root-key-0123456789-abcdefghij';
const BASE = 'https://git.lan/forge'; // sous-chemin : tout doit rester sous BASE/api/v1/
const TOKEN = '0123456789abcdef0123456789abcdef01234567';
const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

function fakeDb() {
  const cols = new Map();
  const match = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
  const make = () => {
    const rows = [];
    return {
      rows, createIndex: async () => 'ok',
      find: (f = {}) => ({ toArray: async () => rows.filter((d) => match(d, f)).map((x) => structuredClone(x)) }),
      findOne: async (f) => { const r = rows.find((d) => match(d, f)); return r ? structuredClone(r) : null; },
      insertOne: async (d) => { rows.push(structuredClone(d)); return {}; },
      deleteMany: async () => ({}), updateMany: async () => ({}),
      updateOne: async (f, u, o = {}) => {
        let d = rows.find((x) => match(x, f));
        if (!d) { if (!o.upsert) return { matchedCount: 0 }; d = { ...f }; rows.push(d); }
        Object.assign(d, structuredClone(u.$set ?? {}));
        return { matchedCount: 1 };
      },
    };
  };
  return { collection: (n) => { if (!cols.has(n)) cols.set(n, make()); return cols.get(n); }, listCollections: () => ({ toArray: async () => [] }), cols };
}

const repo = (full, extra = {}) => ({ full_name: full, owner: { login: full.split('/')[0] }, name: full.split('/')[1], private: true, default_branch: 'main', html_url: `${BASE}/${full}`, updated_at: '2026-01-01T00:00:00Z', permissions: { admin: true, push: true }, ...extra });
const freshWorld = () => ({
  calls: [], forced: null, version: '29.0.0',
  repos: [repo('acme/api'), repo('other/web', { private: false })],
  runs: [{ id: 10, path: 'ci.yml@refs/heads/main', head_branch: 'main', status: 'completed', conclusion: 'success' }],
  pulls: [{ number: 3, title: 'Feature', user: { login: 'bob' }, head: { ref: 'f' }, base: { ref: 'main' }, created_at: '2026-01-01T00:00:00Z', html_url: 'https://evil.example/x' }],
  releases: [], protection: null,
});

function fakeRest(world) {
  const reply = (status, body, headers = {}) => ({ status, ok: status < 300, headers, body });
  return {
    async request(opts) {
      const u = new URL(opts.url);
      assert.ok(u.href.startsWith(`${BASE}/api/v1/`), u.href);
      assert.equal(opts.auth.type, 'bearer');
      const p = u.pathname.slice('/forge/api/v1/'.length); const m = opts.method;
      world.calls.push({ method: m, path: p, query: Object.fromEntries(u.searchParams), json: opts.json, insecure: opts.insecure });
      if (opts.auth.token !== TOKEN) return reply(401, { message: 'REMOTE TEXT MUST NOT LEAK' });
      if (world.forced) return reply(world.forced.status, { message: 'REMOTE TEXT MUST NOT LEAK' });
      if (p === 'version') return reply(200, { version: world.version });
      if (p === 'user') return reply(200, { login: 'me' });
      if (p === 'user/repos' && m === 'GET') return reply(200, world.repos);
      if (p === 'orgs/acme/repos' && m === 'POST') return reply(201, repo(`acme/${opts.json.name}`));
      if (p === 'orgs/acme/repos') return reply(200, world.repos.filter((r) => r.owner.login === 'acme'));
      if (p === 'orgs/acme/labels') return reply(200, [{ id: 8, name: 'Org' }]);
      const x = /^repos\/([\w.-]+\/[\w.-]+)(?:\/(.*))?$/.exec(p);
      if (!x) return reply(404, {});
      const [, full, rest = ''] = x;
      const found = world.repos.find((r) => r.full_name === full);
      if (!found) return reply(404, {});
      if (!rest) { if (m === 'PATCH') Object.assign(found, opts.json); return reply(200, found); }
      if (rest === 'actions/runs') return reply(200, { total_count: full === 'acme/api' ? world.runs.length : 0, workflow_runs: full === 'acme/api' ? world.runs : [] });
      if (rest === 'pulls') return reply(200, full === 'acme/api' ? world.pulls : []);
      if (rest === 'issues' && m === 'POST') return reply(201, { number: 5 });
      if (rest === 'issues') return reply(200, [{ number: 2, title: 'Bug', user: { login: 'bob' } }]);
      if (rest === 'labels') return reply(200, [{ id: 4, name: 'bug' }]);
      if (rest === 'releases') return reply(200, world.releases);
      if (rest.startsWith('actions/secrets/')) return reply(204, '');
      if (rest === 'branch_protections' && m === 'POST') { world.protection = opts.json; return reply(201, opts.json); }
      if (rest === 'branch_protections/main') {
        if (!world.protection) return reply(404, {});
        if (m === 'PATCH') Object.assign(world.protection, opts.json);
        return reply(200, world.protection);
      }
      if (rest === 'hooks' && m === 'POST') return reply(201, { id: 7 });
      if (/^pulls\/\d+\/merge$/.test(rest)) return reply(200, '');
      if (/^actions\/runs\/\d+\/(rerun|rerun-failed-jobs|cancel)$/.test(rest)) return reply(201, {});
      return reply(404, {});
    },
  };
}

async function setup(world = freshWorld()) {
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  for (const role of ['admin', 'operator', 'viewer']) await repos.users.create({ email: `${role}@x.io`, passwordHash: pw, role });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', MCP_API_KEY: ROOT, SCHEDULER_ENABLED: 'false' });
  const db = fakeDb();
  const app = await buildServer({ withDb: false, repos, config, db, crypto: createCrypto({ masterKey: 'e'.repeat(64) }), connectorOverrides: { rest: fakeRest(world) } });
  await app.listen({ host: '127.0.0.1', port: 0 });
  cleanups.push(() => app.close());
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const login = async (email) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } })).json().accessToken}` });
  const admin = await login('admin@x.io'); const operator = await login('operator@x.io'); const viewer = await login('viewer@x.io');
  const events = [];
  app.modules.bus.onAny((e) => { if (e.moduleId === 'gitea') events.push(e); });
  const mk = async (name, extra = {}) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId: 'gitea', name, visibility: 'shared', config: { instanceName: name, baseUrl: BASE, token: TOKEN, ...extra } } });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const call = (inst, method, path, headers = admin, payload) => app.inject({ method, url: `/api/modules/gitea/instances/${inst.id}${path}`, headers, payload });
  const mcp = async () => {
    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${ROOT}` } } }));
    cleanups.push(() => c.close());
    return c;
  };
  const audit = () => db.cols.get('mod_gitea_actions')?.rows ?? [];
  return { app, db, admin, operator, viewer, mk, call, mcp, events, world, audit };
}
const refresh = async (s, inst) => (await s.call(inst, 'POST', '/refresh')).json();
const types = (s, type) => s.events.filter((e) => e.type === type);

const latest = async (s, inst) => (await s.call(inst, 'GET', '/latest')).json().snapshot;

test('manifeste chargé, outils exposés ; les outils d\'administration sont refusés à une clé API', async () => {
  const s = await setup();
  const entry = s.app.modules.registry.get('gitea');
  assert.equal(entry.status, 'loaded', String(entry.error));
  // /mcp ne liste les outils d'un module qu'une fois une instance créée.
  await s.mk('GT');
  const names = (await (await s.mcp()).listTools()).tools.map((t) => t.name).filter((n) => n.startsWith('gitea_'));
  assert.ok(names.includes('gitea_list_pull_requests'));
  assert.equal(names.includes('gitea_list_security_alerts'), false);
  for (const hidden of ['gitea_create_repo', 'gitea_set_actions_secret', 'gitea_get_repo_administration']) assert.equal(names.includes(hidden), false, hidden);
});

test('adresse : formes refusées, sous-chemin conservé', () => {
  for (const bad of ['', 'git.lan', 'ftp://git.lan', 'https://u:p@git.lan', 'https://git.lan/?a=1', 'https://git.lan/#x']) assert.throws(() => baseUrlOf({ baseUrl: bad }), { code: 'invalid_target' }, bad);
  assert.equal(baseUrlOf({ baseUrl: 'http://git.lan:3000/forge//' }), 'http://git.lan:3000/forge/');
});

test('collecte : premier passage muet, puis événements ; liens hors adresse écartés ; TLS vérifié par défaut', async () => {
  const world = freshWorld();
  const s = await setup(world);
  const inst = await s.mk('GT');
  assert.equal((await refresh(s, inst)).status, 'ok');
  const first = await latest(s, inst);
  assert.deepEqual(first.counts, { repos: 2, collected: 2, ciFailing: 0, pulls: 1, issues: 2 });
  assert.equal(first.version, '29.0.0');
  assert.equal(first.repos.find((r) => r.fullName === 'acme/api').pulls[0].url, null);
  assert.ok(world.calls.every((c) => c.insecure === false));
  assert.equal(world.calls.find((c) => c.path.endsWith('/issues')).query.type, 'issues');
  for (const t of ['gitea.ci.failed', 'gitea.pr.opened', 'gitea.release.published']) assert.equal(types(s, t).length, 0, t);

  world.runs = [{ ...world.runs[0], id: 11, conclusion: 'failure' }, ...world.runs];
  world.pulls = [{ ...world.pulls[0], number: 4, title: 'Nouvelle' }, ...world.pulls];
  await refresh(s, inst); await refresh(s, inst);
  assert.equal(types(s, 'gitea.ci.failed').length, 1);
  assert.equal(types(s, 'gitea.pr.opened').length, 1);
  const raw = JSON.stringify([await latest(s, inst), s.events.map((e) => e.payload), s.db.cols.get('mod_gitea_state')?.rows]);
  for (const forbidden of [TOKEN, 'REMOTE TEXT']) assert.equal(raw.includes(forbidden), false, forbidden);
  world.runs = [{ ...world.runs[0], id: 12, conclusion: 'success' }];
  await refresh(s, inst);
  assert.equal(types(s, 'gitea.ci.recovered').length, 1);
});

test('versions : liste des runs, relance et annulation selon le serveur', async () => {
  assert.deepEqual(featuresOf('1.24.6'), { runs: false, rerun: false, cancel: false });
  assert.deepEqual(featuresOf('1.25.0'), { runs: true, rerun: false, cancel: false });
  assert.deepEqual(featuresOf('1.27.0'), { runs: true, rerun: true, cancel: false });
  assert.deepEqual(featuresOf('30.0.0+dev-26'), { runs: true, rerun: true, cancel: true });
  const world = freshWorld(); world.version = '1.24.0';
  const s = await setup(world);
  const inst = await s.mk('GT');
  assert.equal((await refresh(s, inst)).status, 'ok');
  assert.equal((await latest(s, inst)).repos[0].runs, null);
  assert.equal(world.calls.some((c) => c.path.includes('/actions/runs')), false);
  const rerun = await s.call(inst, 'POST', '/repos/acme/api/runs/10/rerun', s.operator, {});
  assert.equal(rerun.statusCode, 409); assert.match(rerun.body, /UNSUPPORTED/);
});

test('périmètre ; jeton refusé = down ; test de connexion sans envoi du jeton vers une autre adresse', async () => {
  const s = await setup();
  const inst = await s.mk('GT-acme', { owner: 'acme' });
  await refresh(s, inst);
  assert.deepEqual((await latest(s, inst)).repos.map((r) => r.fullName), ['acme/api']);
  assert.equal((await s.call(inst, 'POST', '/repos/other/web/pulls/3/merge', s.admin, {})).statusCode, 404);
  const probe = async (baseUrl) => (await s.app.inject({ method: 'POST', url: '/api/modules/gitea/test-connection', headers: s.admin, payload: { instanceId: inst.id, baseUrl, token: '********' } })).json();
  assert.equal((await probe(BASE)).ok, true);
  const before = s.world.calls.length;
  assert.deepEqual(await probe('https://evil.example'), { ok: false, error: 'token_required' });
  assert.equal(s.world.calls.length, before);
  s.world.forced = { status: 401 };
  assert.equal((await refresh(s, inst)).status, 'down');
  assert.equal(types(s, 'gitea.down').length, 1);
});

test('droits et actions : formats Gitea, administration = admin + option', async () => {
  const world = freshWorld();
  const s = await setup(world);
  const off = await s.mk('GT-off');
  const on = await s.mk('GT-on', { allowAdministration: true });
  const merge = (h) => s.call(off, 'POST', '/repos/acme/api/pulls/3/merge', h, { method: 'squash' });
  assert.equal((await merge(s.viewer)).statusCode, 403);
  assert.equal((await merge(s.operator)).statusCode, 200);
  const sent = (path, method = 'POST') => world.calls.findLast((c) => c.path === path && c.method === method)?.json;
  assert.deepEqual(sent('repos/acme/api/pulls/3/merge'), { do: 'squash' });
  assert.equal((await s.call(off, 'POST', '/repos/acme/api/issues', s.operator, { title: 'T', labels: ['BUG', 'org'] })).statusCode, 200);
  assert.deepEqual(sent('repos/acme/api/issues').labels, [4, 8]);
  const unknown = await s.call(off, 'POST', '/repos/acme/api/issues', s.operator, { title: 'T', labels: ['absent'] });
  assert.equal(unknown.statusCode, 400); assert.match(unknown.body, /invalid_label/);
  const refused = await s.call(off, 'POST', '/repos/acme/api/archive', s.admin, { archived: true });
  assert.equal(refused.statusCode, 403); assert.match(refused.body, /ADMIN_DISABLED/);
  assert.equal((await s.call(on, 'PATCH', '/repos/acme/api/settings', s.admin, { homepage: 'https://x.io', allowRebaseMerge: false })).statusCode, 200);
  assert.deepEqual(sent('repos/acme/api', 'PATCH'), { website: 'https://x.io', allow_rebase: false });
  assert.equal((await s.call(on, 'POST', '/repos', s.admin, { name: 'neuf', organization: 'acme' })).statusCode, 200);
});

test('protection de branche : création puis mise à jour partielle', async () => {
  const world = freshWorld();
  const s = await setup(world);
  const inst = await s.mk('GT', { allowAdministration: true });
  const put = (payload) => s.call(inst, 'PUT', '/repos/acme/api/protection', s.admin, payload);
  assert.equal((await put({ branch: 'main', requiredReviews: 0 })).statusCode, 200);
  assert.deepEqual(world.protection, { rule_name: 'main', enable_push: true, required_approvals: 0 });
  world.protection.require_signed_commits = true;
  assert.equal((await put({ branch: 'main', requiredReviews: 2 })).statusCode, 200);
  assert.equal(world.protection.required_approvals, 2);
  assert.equal(world.protection.require_signed_commits, true);
});

test('secrets et webhooks : absents de l\'audit et des événements', async () => {
  const world = freshWorld();
  const s = await setup(world);
  const inst = await s.mk('GT', { allowAdministration: true });
  assert.equal((await s.call(inst, 'PUT', '/repos/acme/api/secrets/deploy_key', s.admin, { value: 'TRES-SECRET' })).statusCode, 200);
  assert.deepEqual(world.calls.find((c) => c.method === 'PUT').json, { data: 'TRES-SECRET' });
  assert.equal((await s.call(inst, 'PUT', '/repos/acme/api/secrets/GITEA_X', s.admin, { value: 'v' })).statusCode, 400);
  assert.equal((await s.call(inst, 'POST', '/repos/acme/api/webhooks', s.admin, { url: 'https://x.io/h/JETON-URL', secret: 'SIGNATURE' })).statusCode, 200);
  assert.equal(world.calls.find((c) => c.path.endsWith('/hooks')).json.type, 'gitea');
  const trace = JSON.stringify([s.audit(), s.events.map((e) => e.payload)]);
  assert.match(trace, /secret\.set/);
  for (const forbidden of ['TRES-SECRET', 'SIGNATURE', 'JETON-URL', TOKEN]) assert.equal(trace.includes(forbidden), false, forbidden);
});

test('client : pagination plafonnée par le serveur, redirection hors adresse refusée', async () => {
  const pages = [];
  const rest = { request: async ({ url }) => { const page = Number(new URL(url).searchParams.get('page')); pages.push(page); return { status: 200, headers: { 'x-total-count': '5' }, body: page < 3 ? [page, page] : [page] }; } };
  const api = createClient({ baseUrl: BASE, token: TOKEN }, { connectors: { rest } }, { key: 'pages' });
  assert.deepEqual(await api.list('x', {}, { max: 10 }), { items: [1, 1, 2, 2, 3], truncated: false });
  assert.deepEqual(pages, [1, 2, 3]);
  for (const location of ['https://evil.example/x', 'https://git.lan/autre']) {
    const evil = createClient({ baseUrl: BASE, token: TOKEN }, { connectors: { rest: { request: async () => ({ status: 301, headers: { location }, body: '' }) } } }, { key: location });
    await assert.rejects(() => evil.get('x'), { code: 'invalid_request' });
  }
  assert.equal(mapError(403, {}), 'FORBIDDEN');
});
