// Module github : chargé par le loader réel, face à une fausse API GitHub (connecteur REST substitué) et une base en mémoire.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { createClient, mapError, setThrottle } from '../backend/client.js';
import * as R from '../backend/read.js';
import { sealSecret } from '../backend/actions.js';

setThrottle(0);
const ROOT = 'root-key-0123456789-abcdefghij';
const TOKEN = 'github_pat_very_secret_0123456789abcdef';
const SODIUM = createRequire(import.meta.url)('libsodium-wrappers');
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

const repo = (full, extra = {}) => ({ full_name: full, owner: { login: full.split('/')[0] }, name: full.split('/')[1], private: true, default_branch: 'main', html_url: `https://github.com/${full}`, permissions: { admin: true, push: true }, ...extra });
const freshWorld = () => ({
  calls: [], etags: false, headers: {}, forced: null,
  repos: [repo('acme/api'), repo('other/web', { private: false })],
  runs: [{ id: 10, workflow_id: 1, name: 'CI', head_branch: 'main', status: 'completed', conclusion: 'success' }],
  pulls: [{ number: 3, title: 'Feature', user: { login: 'bob' }, head: { ref: 'f' }, base: { ref: 'main' }, created_at: '2026-01-01T00:00:00Z', requested_reviewers: [] }],
  secretAlerts: [], releases: [], protection: null,
});

function fakeRest(world) {
  const reply = (status, body, headers = {}) => ({ status, ok: status < 300, headers: { ...world.headers, ...headers }, body });
  return {
    async request(opts) {
      const u = new URL(opts.url);
      assert.equal(u.origin, 'https://api.github.com'); // cible fixe
      assert.equal(opts.auth.type, 'bearer');
      assert.ok(opts.headers['user-agent']);
      const p = u.pathname.slice(1); const m = opts.method;
      world.calls.push({ method: m, path: p, query: Object.fromEntries(u.searchParams), json: opts.json, headers: opts.headers });
      if (opts.auth.token !== TOKEN) return reply(401, { message: 'REMOTE TEXT MUST NOT LEAK' });
      if (world.forced) return reply(world.forced.status, { message: 'REMOTE TEXT MUST NOT LEAK' }, world.forced.headers);
      if (p === 'user') return reply(200, { login: 'me' });
      if (p === 'user/repos' && m === 'GET') return reply(200, world.repos);
      if (p === 'orgs/acme/repos' && m === 'POST') return reply(201, repo(`acme/${opts.json.name}`));
      if (p === 'orgs/acme/repos') return reply(200, world.repos.filter((r) => r.owner.login === 'acme'));
      const x = /^repos\/([\w.-]+\/[\w.-]+)(?:\/(.*))?$/.exec(p);
      if (!x) return reply(404, {});
      const [, full, rest = ''] = x;
      const found = world.repos.find((r) => r.full_name === full);
      if (!found) return reply(404, {});
      if (!rest) { if (m === 'PATCH') Object.assign(found, opts.json); return reply(200, found); }
      if (rest === 'actions/runs') return reply(200, { workflow_runs: full === 'acme/api' ? world.runs : [] });
      if (rest === 'pulls') {
        if (world.etags && opts.headers['if-none-match'] === '"v1"') return reply(304, '');
        return reply(200, full === 'acme/api' ? world.pulls : [], world.etags ? { etag: '"v1"' } : {});
      }
      if (rest === 'issues') return reply(200, [{ number: 3, title: 'PR déguisée', pull_request: {} }, { number: 2, title: 'Bug', user: { login: 'bob' } }]);
      if (rest === 'releases') return reply(200, world.releases);
      if (rest === 'dependabot/alerts') return reply(403, { message: 'Dependabot alerts are disabled' });
      if (rest === 'code-scanning/alerts') return reply(404, {});
      if (rest === 'secret-scanning/alerts') return reply(200, full === 'acme/api' ? world.secretAlerts : []);
      if (rest === 'actions/secrets/public-key') return reply(200, { key_id: 'k1', key: world.publicKey });
      if (rest.startsWith('actions/secrets/')) return reply(204, '');
      if (rest === 'branches/main/protection') {
        if (m === 'PUT') { world.protection = opts.json; return reply(200, {}); }
        return world.protection ? reply(200, world.protection) : reply(404, {});
      }
      if (rest === 'hooks' && m === 'POST') return reply(201, { id: 7 });
      if (/^pulls\/\d+\/merge$/.test(rest)) return reply(200, { sha: 'a'.repeat(40) });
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
  app.modules.bus.onAny((e) => { if (e.moduleId === 'github') events.push(e); });
  const mk = async (name, extra = {}) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: admin, payload: { moduleId: 'github', name, visibility: 'shared', config: { instanceName: name, token: TOKEN, ...extra } } });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const call = (inst, method, path, headers = admin, payload) => app.inject({ method, url: `/api/modules/github/instances/${inst.id}${path}`, headers, payload });
  const mcp = async () => {
    const c = new Client({ name: 't', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${ROOT}` } } }));
    cleanups.push(() => c.close());
    return c;
  };
  const audit = () => db.cols.get('mod_github_actions')?.rows ?? [];
  return { app, db, admin, operator, viewer, mk, call, mcp, events, world, audit };
}
const refresh = async (s, inst) => (await s.call(inst, 'POST', '/refresh')).json();
const types = (s, type) => s.events.filter((e) => e.type === type);

test('manifeste chargé, outils exposés ; les outils d\'administration sont refusés à une clé API', async () => {
  const s = await setup();
  const entry = s.app.modules.registry.get('github');
  assert.equal(entry.status, 'loaded', String(entry.error));
  // /mcp ne liste les outils d'un module qu'une fois une instance créée.
  await s.mk('GH0');
  const names = (await (await s.mcp()).listTools()).tools.map((t) => t.name).filter((n) => n.startsWith('github_'));
  assert.ok(names.includes('github_list_pull_requests'));
  for (const hidden of ['github_create_repo', 'github_set_actions_secret', 'github_get_repo_administration']) assert.equal(names.includes(hidden), false, hidden);
});

test('collecte : tous les dépôts sans owner, premier passage muet, puis événements ; secret jamais recopié', async () => {
  const world = freshWorld();
  world.secretAlerts = [{ number: 1, secret_type: 'aws', secret: 'AKIA-LEAKED-VALUE', html_url: 'https://github.com/acme/api/security/secret-scanning/1' }];
  const s = await setup(world);
  const inst = await s.mk('GH');
  assert.equal((await refresh(s, inst)).status, 'ok');
  const first = (await s.call(inst, 'GET', '/latest')).json().snapshot;
  assert.deepEqual(first.counts, { repos: 2, collected: 2, ciFailing: 0, pulls: 1, issues: 2, alerts: 1 });
  assert.equal(first.repos[0].alerts.dependabot, null); // désactivé : non disponible, pas une panne
  for (const t of ['github.ci.failed', 'github.pr.opened', 'github.security.alert', 'github.release.published']) assert.equal(types(s, t).length, 0, t);
  assert.equal(world.calls.find((c) => c.path.endsWith('secret-scanning/alerts')).query.hide_secret, 'true');

  world.runs = [{ ...world.runs[0], id: 11, conclusion: 'failure' }];
  world.pulls = [{ ...world.pulls[0], number: 4, title: 'Nouvelle' }, ...world.pulls];
  world.secretAlerts = [{ ...world.secretAlerts[0], number: 2 }, ...world.secretAlerts];
  await refresh(s, inst); await refresh(s, inst);
  assert.equal(types(s, 'github.ci.failed').length, 1);
  assert.equal(types(s, 'github.pr.opened').length, 1);
  // La sécurité n'est relue que toutes les 15 minutes.
  assert.equal(types(s, 'github.security.alert').length, 0);
  const raw = JSON.stringify([(await s.call(inst, 'GET', '/latest')).json(), s.events.map((e) => e.payload), s.db.cols.get('mod_github_state')?.rows]);
  for (const forbidden of ['AKIA-LEAKED-VALUE', TOKEN, 'REMOTE TEXT']) assert.equal(raw.includes(forbidden), false, forbidden);

  world.runs = [{ ...world.runs[0], id: 12, conclusion: 'success' }];
  await refresh(s, inst);
  assert.equal(types(s, 'github.ci.recovered').length, 1);
});

test('owner et filtre bornent le périmètre ; jeton refusé = down', async () => {
  const s = await setup();
  const inst = await s.mk('GH-acme', { owner: 'acme' });
  await refresh(s, inst);
  assert.deepEqual((await s.call(inst, 'GET', '/latest')).json().snapshot.repos.map((r) => r.fullName), ['acme/api']);
  assert.equal((await s.call(inst, 'POST', '/repos/other/web/pulls/3/merge', s.admin, {})).statusCode, 404);
  const filtered = await s.mk('GH-filtre', { repos: 'other/web, acme/absent' });
  await refresh(s, filtered);
  const snap = (await s.call(filtered, 'GET', '/latest')).json().snapshot;
  assert.deepEqual([snap.repos.map((r) => r.fullName), snap.missing], [['other/web'], ['acme/absent']]);
  s.world.forced = { status: 401 };
  assert.equal((await refresh(s, inst)).status, 'down');
  assert.equal(types(s, 'github.down').length, 1);
});

test('droits : viewer lecture seule, operator actions courantes, administration = admin + option', async () => {
  const s = await setup();
  const off = await s.mk('GH-off');
  const on = await s.mk('GH-on', { allowAdministration: true });
  const merge = (h) => s.call(off, 'POST', '/repos/acme/api/pulls/3/merge', h, { method: 'squash' });
  assert.equal((await merge(s.viewer)).statusCode, 403);
  assert.equal((await merge(s.operator)).statusCode, 200);
  assert.equal((await s.call(off, 'POST', '/repos/acme/api/archive', s.operator, { archived: true })).statusCode, 403);
  const refused = await s.call(off, 'POST', '/repos/acme/api/archive', s.admin, { archived: true });
  assert.equal(refused.statusCode, 403); assert.match(refused.body, /ADMIN_DISABLED/);
  assert.equal((await s.call(off, 'POST', '/repos', s.admin, { name: 'x' })).statusCode, 403);
  assert.equal((await s.call(on, 'POST', '/repos/acme/api/archive', s.admin, { archived: true })).statusCode, 200);
  assert.equal((await s.call(on, 'PUT', '/repos/acme/api/secrets/GITHUB_X', s.admin, { value: 'v' })).statusCode, 400);
  const created = await s.call(on, 'POST', '/repos', s.admin, { name: 'neuf', organization: 'acme' });
  assert.equal(created.statusCode, 200, created.body);
  assert.equal(s.world.calls.find((c) => c.path === 'orgs/acme/repos' && c.method === 'POST').json.private, true);
});

test('secrets et webhooks : chiffrés pour GitHub, absents de l\'audit et des événements', async () => {
  await SODIUM.ready;
  const pair = SODIUM.crypto_box_keypair();
  const world = freshWorld();
  world.publicKey = SODIUM.to_base64(pair.publicKey, SODIUM.base64_variants.ORIGINAL);
  const s = await setup(world);
  const inst = await s.mk('GH', { allowAdministration: true });
  assert.equal((await s.call(inst, 'PUT', '/repos/acme/api/secrets/deploy_key', s.admin, { value: 'TRES-SECRET' })).statusCode, 200);
  const put = world.calls.find((c) => c.method === 'PUT' && c.path.endsWith('/actions/secrets/DEPLOY_KEY'));
  const opened = SODIUM.crypto_box_seal_open(SODIUM.from_base64(put.json.encrypted_value, SODIUM.base64_variants.ORIGINAL), pair.publicKey, pair.privateKey);
  assert.equal(SODIUM.to_string(opened), 'TRES-SECRET');
  assert.equal((await s.call(inst, 'POST', '/repos/acme/api/webhooks', s.admin, { url: 'http://x.io/h' })).statusCode, 400);
  assert.equal((await s.call(inst, 'POST', '/repos/acme/api/webhooks', s.admin, { url: 'https://x.io/h/JETON-URL', secret: 'SIGNATURE' })).statusCode, 200);
  const trace = JSON.stringify([s.audit(), s.events.map((e) => e.payload)]);
  assert.match(trace, /secret\.set/);
  for (const forbidden of ['TRES-SECRET', 'SIGNATURE', 'JETON-URL', TOKEN]) assert.equal(trace.includes(forbidden), false, forbidden);
  assert.equal(typeof (await sealSecret(world.publicKey, 'a')), 'string');
});

test('protection de branche : les réglages non exposés sont reconduits', async () => {
  const world = freshWorld();
  world.protection = { required_linear_history: { enabled: true }, enforce_admins: { enabled: true }, required_status_checks: { strict: true, contexts: ['build'] }, restrictions: { users: [{ login: 'bob' }], teams: [], apps: [] } };
  const s = await setup(world);
  const inst = await s.mk('GH', { allowAdministration: true });
  assert.equal((await s.call(inst, 'PUT', '/repos/acme/api/protection', s.admin, { branch: 'main', requiredReviews: 2 })).statusCode, 200);
  assert.equal(world.protection.required_linear_history, true);
  assert.equal(world.protection.enforce_admins, true);
  assert.deepEqual(world.protection.required_status_checks, { strict: true, contexts: ['build'] });
  assert.deepEqual(world.protection.restrictions.users, ['bob']);
  assert.equal(world.protection.required_pull_request_reviews.required_approving_review_count, 2);
});

test('client : ETag/304, pagination Link, quota, codes d\'erreur', async () => {
  const world = freshWorld(); world.etags = true;
  const ctx = { connectors: { rest: fakeRest(world) } };
  const api = createClient({ token: TOKEN }, ctx, { key: 'etag' });
  assert.deepEqual(await R.listPulls(api, 'acme/api'), await R.listPulls(api, 'acme/api'));
  assert.equal(world.calls.at(-1).headers['if-none-match'], '"v1"');

  let page = 0;
  const paged = createClient({ token: TOKEN }, { connectors: { rest: { request: async () => ({ status: 200, headers: ++page < 3 ? { link: `<https://api.github.com/x?page=${page + 1}>; rel="next"` } : {}, body: [page] }) } } }, { key: 'pages' });
  assert.deepEqual(await paged.list('x', {}, { max: 10 }), { items: [1, 2, 3], truncated: false });
  const evil = createClient({ token: TOKEN }, { connectors: { rest: { request: async () => ({ status: 200, headers: { link: '<https://evil.example/x>; rel="next"' }, body: [1] }) } } }, { key: 'evil' });
  await assert.rejects(() => evil.list('x'), { code: 'invalid_request' });

  world.forced = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) } };
  const limited = createClient({ token: TOKEN }, ctx, { key: 'quota' });
  await assert.rejects(() => limited.get('user'), { code: 'RATE_LIMIT' });
  const before = world.calls.length;
  await assert.rejects(() => limited.get('user'), { code: 'RATE_LIMIT' });
  assert.equal(world.calls.length, before); // aucun appel tant que le quota n'est pas réinitialisé
  assert.equal(mapError(403, { 'x-github-sso': 'required' }), 'SSO_REQUIRED');
  assert.equal(mapError(403, {}, { message: 'The `acme` organization forbids access via a fine-grained personal access token' }), 'ORG_TOKEN_POLICY');
});
