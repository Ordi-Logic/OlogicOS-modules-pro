// security-shield : règles pures, puis loader réel + faux module source (visibilité, rôles, corrections).
import { test, afterEach, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { sanitizeFacts } from '../backend/facts.js';
import { buildFindings, buildPaths, score } from '../backend/rules.js';
import { fixFor } from '../backend/fixes.js';

const UUID = '11111111-2222-3333-4444-555555555555';
const src = (instanceId, moduleId, facts, ok = true) => ({ instanceId, moduleId, name: instanceId, ok, facts: sanitizeFacts({ factsVersion: 1, ...facts }) });

test('facts hostiles : version, types, bornes, objets imbriqués', () => {
  assert.equal(sanitizeFacts(null), null);
  assert.equal(sanitizeFacts({ factsVersion: 2 }), null);
  const d = sanitizeFacts({ factsVersion: 1,
    hosts: [{ key: 'a', name: 'x\u0000'.repeat(500), ips: ['10.0.0.1', 'pas une ip', 7], ports: [{ port: 70000 }, { port: '22' }] }, { name: 'sans clé' }, 'texte'],
    weaknesses: [{ kind: 'updates.security', host: 'a', data: { count: 1, nested: { a: 1 }, list: [1] }, ref: null }] });
  assert.equal(d.hosts.length, 1);
  assert.ok(d.hosts[0].name.length <= 128 && !d.hosts[0].name.includes('\u0000'));
  assert.deepEqual(d.hosts[0].ips, ['10.0.0.1']);
  assert.deepEqual(d.hosts[0].ports.map((p) => p.port), [22]);
  assert.deepEqual(d.weaknesses[0].data, { count: 1 });
});

test('constats : la gravité vient des règles, un type inconnu est ignoré', () => {
  const f = buildFindings([src('i1', 'm', {
    hosts: [{ key: 'h', name: 'srv', ips: ['10.0.0.5'], ports: [{ port: 6379 }, { port: 443 }] }],
    weaknesses: [{ kind: 'inconnu', host: 'h' }, { kind: '__proto__', host: 'h' }, { kind: 'cert.expiring', host: 'h', data: { daysLeft: 90 } }, { kind: 'firewall.open-inbound', host: 'h', data: { port: 0 } }],
  })]);
  assert.deepEqual(f.map((x) => [x.kind, x.severity]), [['firewall.open-inbound', 'critical'], ['port.risky', 'high']]);
});

test('score : aucune donnée = null, jamais 100', () => {
  assert.equal(score([], 0), null);
  assert.equal(score([], 1), 100);
  assert.equal(score(Array(10).fill({ severity: 'critical' }), 1), 0);
});

test('chemins : IP exacte ou nom unique ; ambigu = aucun lien', () => {
  const two = [
    src('a', 'm', { hosts: [{ key: 'h', name: 'web', ips: ['10.0.0.1'] }] }),
    src('b', 'm', { hosts: [{ key: 'h', name: 'web', ips: ['10.0.0.2'] }] }),
  ];
  assert.deepEqual(buildPaths(two, [{ host: 'web', subdomain: 'web' }], []), []);
  const byIp = buildPaths(two, [{ host: '10.0.0.2', subdomain: 'app', port: 80 }], []);
  assert.equal(byIp.length, 1); assert.equal(byIp[0].confirmed, false);
  const dns = src('c', 'cf', { entries: [{ type: 'dns', name: 'app.example.com', ips: [], proxied: true }] });
  assert.equal(buildPaths([...two, dns], [{ host: '10.0.0.2', subdomain: 'app' }], [])[0].confirmed, true);
  assert.equal(buildPaths([...two, dns], [{ host: '10.0.0.2', subdomain: 'app', domain: 'autre.org' }], [])[0].confirmed, false);
});

test('redirections : chemin jusqu’à la cible (même inconnue), constat rattaché et corrigeable, angle mort conservé', () => {
  const fw = src('fw', 'opnsense', {
    hosts: [{ key: 'self', name: 'fw', ips: ['192.168.1.1'] }],
    entries: [{ type: 'wan-rule', nat: true, confirmed: false, rule: UUID, ip: '192.168.1.30', port: 6379 }],
    weaknesses: [{ kind: 'nat.port-forward', host: 'self', data: { port: 6379 }, ref: { uuid: UUID } }],
    blind: ['port-forwards', 'autre chose'],
  });
  assert.deepEqual(fw.facts.blind, ['port-forwards']);
  const findings = buildFindings([fw]);
  const [p] = buildPaths([fw], [], findings);
  assert.deepEqual([p.entry.type, p.host.name, p.confirmed, p.severity, p.findingIds], ['nat', '192.168.1.30', false, 'high', [findings[0].id]]);
  assert.deepEqual(fixFor(findings[0]), { tool: 'opnsense_toggle_port_forward', effect: 'nat-disable', args: { uuid: UUID, enabled: false, instanceId: 'fw' } });
});

test('corrections : catalogue fermé, arguments validés, module source imposé', () => {
  const f = { moduleId: 'opnsense', instanceId: 'i', kind: 'firewall.open-inbound', ref: { uuid: UUID } };
  assert.deepEqual(fixFor(f), { tool: 'opnsense_toggle_firewall_rule', effect: 'rule-disable', args: { uuid: UUID, enabled: false, instanceId: 'i' } });
  assert.equal(fixFor({ ...f, ref: { uuid: 'x; rm' } }), null);
  assert.equal(fixFor({ ...f, moduleId: 'pirate' }), null);
  assert.equal(fixFor({ moduleId: 'cloudflare', instanceId: 'i', kind: 'tls.weak', ref: { zone: 'a.com', setting: 'development_mode' } }), null);
});

// ── Serveur réel ───────────────────────────────────────────────────────────────────────────
const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); delete globalThis.__SHIELD; });
const REAL = fileURLToPath(new URL('..', import.meta.url));
const empty = { type: 'object', properties: {}, additionalProperties: false };
const SRC = {
  manifest: { id: 'linux-host-monitor', version: '1.0.0', apiVersion: 1, category: 'test', name: 'src', instanceConfig: { schema: [] }, mcp: { tools: [
    { name: 'linux_host_monitor_get_security_facts', description: 'f', handler: 'facts', readOnly: true, internal: true, inputSchema: empty },
    { name: 'linux_host_monitor_apply_security_updates', description: 'a', handler: 'apply', destructive: true, inputSchema: { type: 'object', required: ['confirm'], properties: { confirm: { type: 'boolean' } }, additionalProperties: false } },
  ] } },
  code: `export async function register() { return { mcp: {
    facts: async (_a, ctx) => { const g = (globalThis.__SHIELD ??= { done: new Set(), calls: [] });
      return { factsVersion: 1, hosts: [{ key: 'self', name: ctx.instance.name, ips: [] }], weaknesses: g.done.has(ctx.instance.name) ? [] : [{ kind: 'updates.security', host: 'self', data: { count: 3 } }] }; },
    apply: async (_a, ctx) => { const g = globalThis.__SHIELD; g.calls.push(ctx.instance.name); if (!g.noEffect) g.done.add(ctx.instance.name); return { ok: true }; },
  } }; }`,
};

let modDir;
before(async () => {
  modDir = await mkdtemp(path.join(tmpdir(), 'ologicos-shield-'));
  await cp(REAL, path.join(modDir, 'security-shield'), { recursive: true });
  await mkdir(path.join(modDir, 'linux-host-monitor', 'backend'), { recursive: true });
  await writeFile(path.join(modDir, 'linux-host-monitor', 'module.json'), JSON.stringify(SRC.manifest));
  await writeFile(path.join(modDir, 'linux-host-monitor', 'backend', 'index.js'), SRC.code);
});
after(() => rm(modDir, { recursive: true, force: true }));

async function setup() {
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  for (const role of ['admin', 'operator', 'viewer']) await repos.users.create({ email: `${role}@x.io`, passwordHash: pw, role });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', SCHEDULER_ENABLED: 'false', MODULES_DIR: modDir });
  const app = await buildServer({ withDb: false, repos, config, crypto: createCrypto({ masterKey: 'e'.repeat(64) }) });
  await app.ready();
  cleanups.push(() => app.close());
  const users = {};
  for (const role of ['admin', 'operator', 'viewer']) users[role] = { authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@x.io`, password: 'correct-horse' } })).json().accessToken}` };
  const create = async (moduleId, name, visibility) => {
    const r = await app.inject({ method: 'POST', url: '/api/instances', headers: users.admin, payload: { moduleId, name, config: {}, visibility } });
    assert.ok(r.statusCode < 300, r.body);
  };
  await create('linux-host-monitor', 'public-srv', 'shared');
  await create('linux-host-monitor', 'secret-srv', 'private');
  const api = async (method, p, who = 'admin', payload) => {
    const r = await app.inject({ method, url: `/api/modules/security-shield${p}`, headers: users[who], payload });
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
  };
  assert.equal((await api('POST', '/scan')).status, 200);
  return { app, api };
}
const until = async (fn) => { for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timeout'); };

test('visibilité : une instance privée d’autrui ne transparaît ni dans les constats ni dans le score', async () => {
  const { api } = await setup();
  const mine = (await api('GET', '/findings')).body.findings;
  assert.deepEqual(mine.map((f) => f.host).sort(), ['public-srv', 'secret-srv']);
  const theirs = await api('GET', '/findings', 'viewer');
  assert.deepEqual(theirs.body.findings.map((f) => f.host), ['public-srv']);
  assert.ok(!JSON.stringify(theirs.body).includes('secret'));
  assert.ok(!('ref' in theirs.body.findings[0]));
  assert.equal(theirs.body.findings[0].fixable, false);
  const [a, v] = [(await api('GET', '/summary')).body, (await api('GET', '/summary', 'viewer')).body];
  assert.ok(v.score > a.score);
  assert.equal(v.sources.length, 1);
});

test('corrections : admin seulement, confirmation obligatoire, vérifiée par une nouvelle collecte', async () => {
  const { api } = await setup();
  const f = (await api('GET', '/findings')).body.findings.find((x) => x.host === 'public-srv');
  for (const who of ['operator', 'viewer']) {
    assert.equal((await api('GET', `/findings/${f.id}/fix`, who)).status, 403);
    assert.equal((await api('POST', `/findings/${f.id}/fix`, who, { confirm: true })).status, 403);
  }
  assert.equal((await api('POST', `/findings/${f.id}/fix`, 'admin', {})).status, 400);
  assert.equal((await api('POST', `/findings/${'0'.repeat(24)}/fix`, 'admin', { confirm: true })).status, 404);
  const preview = await api('GET', `/findings/${f.id}/fix`);
  assert.equal(preview.body.ok, true); assert.equal(preview.body.tool, 'linux_host_monitor_apply_security_updates');
  assert.deepEqual(globalThis.__SHIELD.calls, []);
  assert.equal((await api('POST', `/findings/${f.id}/fix`, 'admin', { confirm: true })).status, 202);
  const last = await until(async () => (await api('GET', '/runs')).body.last);
  assert.equal(last.status, 'fixed');
  assert.deepEqual(globalThis.__SHIELD.calls, ['public-srv']);
  assert.ok(!(await api('GET', '/findings')).body.findings.some((x) => x.id === f.id));
});

test('correction sans effet : « unverified », jamais « fixed »', async () => {
  const { api } = await setup();
  globalThis.__SHIELD.noEffect = true;
  const [f] = (await api('GET', '/findings')).body.findings;
  await api('POST', `/findings/${f.id}/fix`, 'admin', { confirm: true });
  assert.equal((await until(async () => (await api('GET', '/runs')).body.last)).status, 'unverified');
});
