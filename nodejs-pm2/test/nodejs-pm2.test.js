// Module nodejs-pm2 : archives, .env, réglages PM2, commandes, alertes, puis le vrai chargeur de modules face à un
// faux connecteur SSH en mémoire (aucune commande n'est exécutée).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keepEnvScript } from '../backend/apps.js';
import { Readable } from 'node:stream';
import { conformance } from '../../../core/backend/src/storage/conformance.js';
import { makeHandle } from '../../../core/backend/src/storage/service.js';
import { startOperation } from '../backend/ops.js';
import { createDriver, CHUNK } from '../backend/files.js';
import { templateFiles, TEMPLATE_IDS } from '../backend/templates.js';
import { buildServer } from '../../../core/backend/src/server.js';
import { loadConfig } from '../../../core/backend/src/config/env.js';
import { createCrypto } from '../../../core/backend/src/crypto/index.js';
import { hashPassword } from '../../../core/backend/src/auth/password.js';
import { memoryRepos } from '../../../core/backend/src/test-helpers.js';
import { inspectZip } from '../backend/zip.js';
import * as E from '../backend/envfile.js';
import { normSettings, detectSettings, buildEcosystem } from '../backend/ecosystem.js';
import { exposures, syncProjects } from '../backend/expose.js';
import { createExposureService, createMemoryIntentStore } from '../../../core/backend/src/exposure/index.js';
import { q, commandFor } from '../backend/runner.js';
import { normConfig, hostPortOf, publishedPorts, MASK } from '../backend/validate.js';
import { dockerfile, dockerRunScript, containerSpec } from '../backend/provision.js';
import { track, stateOf } from '../backend/status.js';
import { parseRepo, downloadZip } from '../backend/github.js';
import { assertNodeProject } from '../backend/sources.js';

const cleanups = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()(); });

/** Archive ZIP minimale (sans compression ni CRC) : [{ name, data?, mode? }]. */
function makeZip(files) {
  const locals = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const data = Buffer.from(f.data ?? '');
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE((3 << 8) | 20, 4); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(((f.mode ?? 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(offset, 42);
    locals.push(h, name, data); central.push(c, name); offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('zip : racine ou dossier unique, refus traversal / liens symboliques / package.json absent', () => {
  assert.equal(inspectZip(makeZip([{ name: 'package.json', data: '{}' }])).root, '');
  assert.equal(inspectZip(makeZip([{ name: 'app/package.json' }, { name: 'app/i.js' }, { name: '__MACOSX/x' }])).root, 'app/');
  for (const name of ['../evil', '/etc/passwd', 'a/../../b', 'C:\\x']) assert.throws(() => inspectZip(makeZip([{ name: 'package.json' }, { name }])), { code: 'unsafe_zip' }, name);
  assert.throws(() => inspectZip(makeZip([{ name: 'package.json' }, { name: 'l', data: '/etc', mode: 0o120777 }])), { code: 'unsafe_zip' });
  assert.throws(() => inspectZip(makeZip([{ name: 'a/x.js' }, { name: 'b/package.json' }])), { code: 'no_package_json' });
  assert.throws(() => inspectZip(Buffer.from('pas une archive, vraiment pas')), { code: 'invalid_zip' });
});

test('.env : masquage, ordre et commentaires préservés, valeurs inchangées, guillemets', () => {
  const src = '# tête\nexport A=1\nB="deux mots" # fin\nC=\'x\'\nM="l1\nl2"\nA2=\n';
  assert.deepEqual(E.listEnv(src).map((e) => [e.key, e.value]), [['A', '1'], ['B', 'deux mots'], ['C', 'x'], ['M', 'l1\nl2'], ['A2', '']]);
  const masked = E.maskText(src);
  assert.ok(!masked.includes('deux mots') && !masked.includes('l1') && masked.includes('# fin'));
  assert.equal(E.unmaskText(masked, src), src);
  const next = E.applyEntries(src, [{ key: 'A', value: MASK }, { key: 'B', value: 'trois mots' }, { key: 'D', value: 'a#b' }]);
  assert.equal(next, '# tête\nexport A=1\nB=\'trois mots\' # fin\nD=\'a#b\'\n');
  assert.throws(() => E.applyEntries(src, [{ key: 'Z', value: MASK }]), { code: 'masked_value_unknown' });
  assert.throws(() => E.applyEntries(src, [{ key: 'a b', value: '' }]), { code: 'invalid_env_key' });
  assert.equal(E.redactWith('token=abcdef123 ok', 'T=abcdef123\nS=ok'), `token=${MASK} ok`);
});

test('réglages PM2 : détection, cluster interdit avec npm, secrets refusés, écosystème', () => {
  assert.equal(detectSettings({ scripts: { start: 'node server.js' } }).entry, 'server.js');
  assert.equal(detectSettings({ scripts: { start: 'next start' } }).type, 'npm');
  assert.equal(detectSettings({ main: 'src/app.js' }).entry, 'src/app.js');
  assert.throws(() => normSettings({ type: 'npm', execMode: 'cluster' }), { code: 'cluster_needs_script' });
  assert.throws(() => normSettings({ env: { API_TOKEN: 'x' } }), { code: 'secret_in_env' });
  assert.throws(() => normSettings({ entry: '../x.js' }), { code: 'invalid_entry' });
  assert.throws(() => normSettings({ persistent: ['node_modules'] }), { code: 'invalid_persistent' });
  assert.throws(() => normSettings({ buildScript: 'a b' }), { code: 'invalid_script' });
  const eco = buildEcosystem('a', normSettings({ type: 'npm', args: ['--x'], loadDotenv: true }), '/srv/b/a');
  assert.match(eco, /"script": "npm"/); assert.ok(!eco.includes('env-file'));
  assert.match(buildEcosystem('a', normSettings({ execMode: 'cluster', instances: 'max', loadDotenv: true }), '/srv/b/a'), /env-file=\/srv\/b\/a\/shared\/\.env/);
});

test('configuration et commandes : échappement, mode Docker, sudo', () => {
  assert.equal(q('a\'b $(x)'), '\'a\'\\\'\'b $(x)\'');
  const cfg = normConfig({ runtime: 'docker', hostRef: 'h1', publishedPorts: '3000:3000, 80:8080/tcp' });
  assert.match(commandFor(cfg, 'ls'), /^docker exec -i 'ologicos-pm2' bash -c 'ls'$/);
  assert.match(commandFor(cfg, 'ls', { host: true }), /^bash -lc/);
  assert.match(commandFor({ runtime: 'native' }, 'ls', { root: true }), /sudo -n bash -c/);
  assert.match(dockerRunScript(cfg), /-p '3000:3000' -p '80:8080\/tcp'/);
  assert.match(dockerfile(cfg), /FROM node:24-bookworm-slim/);
  for (const bad of [{ hostRef: '' }, { hostRef: 'a b' }, { baseDir: '/' }, { baseDir: '/srv/../etc' }, { publishedPorts: '1;2' }, { publishedPorts: '1-500:1-500' }, { containerName: 'a b' }]) {
    assert.throws(() => normConfig({ hostRef: 'h1', ...bad }), JSON.stringify(bad));
  }
  assert.equal(normConfig({ hostKind: 'docker', hostRef: 'h1', runtime: 'native' }).runtime, 'docker');
  assert.deepEqual(publishedPorts('8000-8001:3000-3001'), ['8000:3000', '8001:3001']);
  assert.equal(hostPortOf(cfg, 8080), 80);
  assert.equal(hostPortOf(cfg, 4000), null);
  assert.equal(hostPortOf(normConfig({ hostRef: 'h1' }), 4000), 4000);
  assert.deepEqual(containerSpec(cfg).HostConfig.PortBindings['8080/tcp'], [{ HostPort: '80' }]);
});

test('alertes : une transition = un événement', () => {
  const st = stateOf('t1');
  const o = (status, restarts = 0) => ({ apps: [{ name: 'a' }], processes: [{ name: 'a', status, restarts, cpu: 1, memory: 2 }] });
  const types = (r) => r.events.map((e) => e.type);
  assert.deepEqual(types(track(st, o('online'), 1000)), []);
  assert.deepEqual(types(track(st, o('errored'), 2000)), ['app-down']);
  assert.deepEqual(types(track(st, o('errored'), 3000)), []);
  assert.deepEqual(types(track(st, o('online'), 4000)), ['app-recovered']);
  assert.deepEqual(types(track(st, o('online', 3), 5000)), ['app-restart-loop']);
  assert.deepEqual(types(track(st, null, 6000)), []);
  assert.deepEqual(types(track(st, null, 7000)), ['host-offline']);
  assert.deepEqual(types(track(st, o('online', 3), 8000)), ['host-recovered']);
});

// ── Chargeur réel + faux connecteur ─────────────────────────────────────────────────────────
const ENV = 'GREETING=salut-secret\n';
const OLD = '20260101-000000-abcd';
function fakeSsh() {
  const w = { calls: [], env: ENV, status: 'online', current: OLD };
  return {
    w,
    exec: async (_target, command, { stdin } = {}) => {
      w.calls.push({ command, stdin });
      let stdout = '';
      if (command.includes('readdirSync(base')) {
        stdout = JSON.stringify({ node: 'v24.0.0', pm2: '6.0.0', error: null,
          processes: [{ name: 'web', status: w.status, mode: 'cluster', restarts: 0, cpu: 1, memory: 10, pid: 1 }],
          apps: [{ name: 'web', current: w.current, releases: [OLD], version: '1.0.0', settings: { entry: 'server.js', healthDelaySec: 2 }, scripts: [{ name: 'hello', command: 'echo x' }] }] });
      } else if (command.includes('.env') && command.includes('cat ') && !stdin) stdout = w.env;
      else if (command.includes('readlink')) stdout = `releases/${OLD}\n`;
      else if (command.includes('shared/.env.tmp')) w.env = String(stdin);
      const switched = /ln -sfn .*?releases\/(\d{8}-\d{6}-[a-f0-9]{4})/.exec(command);
      if (switched) w.current = switched[1];
      return { code: 0, stdout, stderr: '' };
    },
    hostKey: async () => ({ sha256: 'SHA256:abc' }), shellQuote: q, close() {},
  };
}

/** Juste assez de MongoDB pour la collection `projects` : filtres par égalité et `$set`. */
function fakeDb() {
  const cols = new Map();
  return { collection: (name) => {
    if (!cols.has(name)) cols.set(name, []);
    const rows = cols.get(name);
    const match = (f = {}) => (r) => Object.entries(f).every(([k, v]) => r[k] === v);
    return {
      collectionName: name,
      createIndex: async () => {},
      find: (f) => ({ toArray: async () => rows.filter(match(f)).map((r) => ({ ...r })) }),
      findOne: async (f) => rows.find(match(f)) ?? null,
      insertOne: async (d) => { rows.push({ ...d }); },
      updateOne: async (f, u) => { const r = rows.find(match(f)); if (r) Object.assign(r, u.$set); },
      deleteOne: async (f) => { const i = rows.findIndex(match(f)); if (i >= 0) rows.splice(i, 1); },
    };
  } };
}

async function setup({ db, rest } = {}) {
  const ssh = fakeSsh();
  const repos = memoryRepos();
  const pw = await hashPassword('correct-horse');
  for (const role of ['admin', 'operator', 'viewer']) await repos.users.create({ email: `${role}@x.io`, passwordHash: pw, role });
  const config = loadConfig({ JWT_SECRET: 'x'.repeat(40), LOG_LEVEL: 'silent', SCHEDULER_ENABLED: 'false' });
  const app = await buildServer({ withDb: false, repos, db, config, crypto: createCrypto({ masterKey: 'e'.repeat(64) }), connectorOverrides: { ssh, ...(rest ? { rest } : {}) } });
  cleanups.push(() => app.close());
  const login = async (role) => ({ authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@x.io`, password: 'correct-horse' } })).json().accessToken}` });
  const [admin, op, viewer] = [await login('admin'), await login('operator'), await login('viewer')];
  const create = (headers, moduleId, name, config, extra = {}) => app.inject({ method: 'POST', url: '/api/instances', headers, payload: { moduleId, name, config, ...extra } });
  const made = async (...args) => { const r = await create(...args); assert.equal(r.statusCode, 201, r.body); return r.json().id ?? r.json()._id; };
  const machine = (name) => ({ instanceName: name, host: '10.0.0.9', username: 'u', authType: 'password', password: 'SECRET-PW', osType: 'linux' });
  const hostRef = await made(admin, 'ssh-bastion', 'srv', machine('srv'));
  const id = await made(admin, 'nodejs-pm2', 'Node', { instanceName: 'Node', hostKind: 'ssh', hostRef });
  const call = (method, url, headers, payload) => app.inject({ method, url: `/api/modules/nodejs-pm2/${id}${url}`, headers, payload });
  const wait = async (res) => {
    assert.equal(res.statusCode, 202, res.body);
    for (let i = 0; i < 100; i += 1) {
      const o = (await call('GET', `/operations/${res.json().operationId}`, admin)).json();
      if (o.status !== 'running') return o;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('opération trop longue');
  };
  return { ssh, app, admin, op, viewer, call, wait, create, made, machine, id };
}

test('suppression d’une version : hors service seulement, jamais pour un viewer', async () => {
  const { ssh, op, viewer, call, wait } = await setup();
  const del = (headers, release) => call('DELETE', `/apps/web/releases/${release}`, headers);
  const removed = () => ssh.w.calls.filter((c) => c.command.includes('rm -rf') && c.command.includes(`releases/${OLD}`));
  assert.equal((await del(viewer, OLD)).statusCode, 403);
  assert.equal((await wait(await del(op, OLD))).code, 'release_in_service');
  assert.equal((await wait(await del(op, '20250101-000000-ffff'))).code, 'invalid_release');
  assert.equal(removed().length, 0);
  ssh.w.current = '20260202-000000-beef';
  assert.equal((await wait(await del(op, OLD))).status, 'ok');
  assert.equal(removed().length, 1);
});

test('machine cible : un opérateur ne peut pas désigner un hôte privé qu’il ne voit pas, ni une instance non fédérée', async () => {
  const { admin, op, create, made, machine } = await setup();
  const secret = await made(admin, 'ssh-bastion', 'prive', machine('prive'), { visibility: 'private' });
  const refused = await create(op, 'nodejs-pm2', 'vol', { instanceName: 'vol', hostRef: secret });
  assert.equal(refused.statusCode, 400, refused.body);
  assert.equal((await create(admin, 'nodejs-pm2', 'x', { instanceName: 'x', hostRef: 'inconnu' })).statusCode, 400);
  assert.equal((await create(admin, 'nodejs-pm2', 'y', { instanceName: 'y', hostRef: secret })).statusCode, 201);
});

test('exposition par projet : une entrée par projet joignable, identifiant renouvelé après suppression', async () => {
  const rows = [];
  const db = { forInstance: () => ({ collection: () => ({
    find: () => ({ toArray: async () => rows.map((r) => ({ ...r })) }),
    insertOne: async (d) => { rows.push(d); },
    updateOne: async (f, u) => { Object.assign(rows.find((r) => r.app === f.app), u.$set); },
    deleteOne: async (f) => { rows.splice(rows.findIndex((r) => r.app === f.app), 1); },
  }) }) };
  const ctx = { db, federation: { resolve: async () => ({ osType: 'linux', host: '10.0.0.9', port: 22, username: 'u', password: 'p' }) } };
  const instance = { id: 'i1', name: 'Node', enabled: true, config: { hostRef: 'h1' } };
  await syncProjects(ctx, instance, [{ name: 'api_v2', settings: { port: 3000 } }, { name: 'worker', settings: {} }]);
  const [item, ...rest] = await exposures(ctx, instance);
  assert.equal(rest.length, 0);
  assert.deepEqual([item.label, item.host, item.port, item.subdomain], ['api_v2', '10.0.0.9', 3000, 'api-v2']);

  const registry = new Map([['nodejs-pm2', { status: 'loaded', manifest: { exposes: [{ id: 'project', protocol: 'http', dynamic: true }] }, handlers: { exposures: (i) => exposures(ctx, i) } }]]);
  const service = createExposureService({ registry, listInstances: async () => [instance], store: createMemoryIntentStore() });
  assert.deepEqual(await service.list(), []);
  await assert.rejects(service.setIntent('nodejs-pm2', 'i1', 'project', { enabled: true }), { code: 'NOT_FOUND' });
  await service.setIntent('nodejs-pm2', 'i1', item.id, { enabled: true });
  assert.deepEqual((await service.list()).map((x) => [x.exposeId, x.port, x.tls]), [[item.id, 3000, true]]);

  await syncProjects(ctx, instance, []);
  await syncProjects(ctx, instance, [{ name: 'api_v2', settings: { port: 3000 } }]);
  assert.deepEqual(await service.list(), [], 'un projet recréé n’est pas exposé d’office');
});

test('chargeur : manifeste chargé, RBAC, .env masqué puis réécrit sans passer par la ligne de commande', async () => {
  const { ssh, app, admin, op, viewer, call } = await setup();
  const m = (await app.inject({ url: '/api/modules', headers: admin })).json().find((x) => x.id === 'nodejs-pm2');
  assert.equal(m?.status, 'loaded', m?.error);
  assert.deepEqual((await call('GET', '/apps/web/env', viewer)).json(), { entries: [{ key: 'GREETING', value: MASK }] });
  assert.equal((await call('GET', '/logs?name=web', viewer)).statusCode, 403);
  assert.equal((await call('PUT', '/apps/web/env', viewer, { entries: [] })).statusCode, 403);
  assert.equal((await call('POST', '/apps/web/env/reveal', op, {})).statusCode, 403);
  assert.equal((await call('POST', '/apps/web/env/reveal', op, { key: 'GREETING' })).json().value, 'salut-secret');
  assert.equal((await call('PUT', '/apps/web/env', op, { entries: [{ key: 'GREETING', value: 'nouveau-salut' }] })).statusCode, 200);
  assert.equal(ssh.w.env, 'GREETING=nouveau-salut\n');
  assert.ok(!ssh.w.calls.some((c) => c.command.includes('nouveau-salut') || c.command.includes('SECRET-PW')));
  assert.equal((await call('POST', '/processes/control', op, { name: 'web', action: 'delete' })).statusCode, 400);
  assert.equal((await call('POST', '/processes/control', op, { name: 'inconnu', action: 'restart' })).statusCode, 404);
});

test('déploiement : archive refusée avant tout envoi ; application instable → retour à la version précédente', async () => {
  const { ssh, op, viewer, call, wait } = await setup();
  const push = (headers, zip) => call('POST', '/apps/web/deploy', { ...headers, 'content-type': 'application/octet-stream' }, zip);
  const zip = makeZip([{ name: 'package.json', data: '{}' }]);
  assert.equal((await push(viewer, zip)).statusCode, 403);
  assert.equal((await push(op, makeZip([{ name: '../x' }]))).statusCode, 400);
  assert.equal(ssh.w.calls.length, 0);
  ssh.w.status = 'errored';
  const r = await wait(await push(op, zip));
  assert.deepEqual([r.status, r.code], ['failed', 'UNHEALTHY'], r.log);
  const switches = ssh.w.calls.map((c) => c.command).filter((c) => c.includes('ln -sfn'));
  assert.equal(switches.length, 2);
  assert.ok(switches[1].includes(OLD), 'retour sur la version précédente');
});

test('application neuve qui ne démarre pas : conservée, ni retour arrière ni suppression', async () => {
  const { ssh, op, call, wait } = await setup();
  const exec = ssh.exec;
  ssh.exec = async (t, command, o) => (command.includes('readlink') && !command.includes('readdirSync') ? { code: 0, stdout: '', stderr: '' } : exec(t, command, o));
  ssh.w.status = 'errored';
  const r = await wait(await call('POST', '/apps/web/deploy', { ...op, 'content-type': 'application/octet-stream' }, makeZip([{ name: 'package.json', data: '{}' }])));
  assert.deepEqual([r.status, r.code], ['ok', 'NOT_STARTED'], r.log);
  const commands = ssh.w.calls.map((c) => c.command);
  assert.equal(commands.filter((c) => c.includes('ln -sfn')).length, 1);
  assert.ok(!commands.some((c) => /^rm -rf |rm -f .*current/.test(c)), 'rien n’est supprimé');
});

test('préparation automatique : installation lancée une seule fois, échec non relancé sans « Réessayer »', async () => {
  const { ssh, viewer, op, call } = await setup();
  const exec = ssh.exec;
  let broken = true;
  // Machine nue : la détection ne voit rien ; l'installation échoue tant que `broken`.
  ssh.exec = async (target, command, opts) => {
    if (command.includes('NodeSource') || command.includes('nodesource')) { ssh.w.calls.push({ command }); return { code: broken ? 1 : 0, stdout: '', stderr: '' }; }
    if (command.includes('echo "node=')) return { code: 0, stdout: 'node=\n', stderr: '' };
    return exec(target, command, opts);
  };
  const ensure = async (headers, retry = false) => (await call('POST', '/host/ensure', headers, { retry }));
  const settle = async (operationId) => {
    for (let i = 0; i < 100; i += 1) {
      const o = (await call('GET', `/operations/${operationId}`, op)).json();
      if (o.status !== 'running') return o;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('opération trop longue');
  };
  const installs = () => ssh.w.calls.filter((c) => c.command.includes('nodesource')).length;

  assert.equal((await ensure(viewer)).statusCode, 403);
  const first = (await ensure(op)).json();
  assert.equal(first.status, 'installing');
  assert.equal((await settle(first.operationId)).status, 'failed');
  assert.deepEqual((await ensure(op)).json(), { status: 'failed', code: 'INSTALL_FAILED' });
  assert.equal(installs(), 1);

  broken = false;
  const again = (await ensure(op, true)).json();
  assert.equal((await settle(again.operationId)).status, 'ok');
  assert.deepEqual((await ensure(op)).json(), { status: 'ready' });
  assert.equal(installs(), 2);
});

// ── Création sans archive et montage ────────────────────────────────────────────────────────
test('modèles : package.json lançable, port lu dans PORT, identifiant inconnu refusé', () => {
  for (const id of TEMPLATE_IDS) {
    const files = Object.fromEntries(templateFiles(id, 'neuf'));
    assert.equal(detectSettings(JSON.parse(files['package.json'])).entry, 'index.js');
    new Function(files['index.js']); // syntaxe valide
    if (id !== 'empty') assert.match(files['index.js'], /process\.env\.PORT/);
  }
  assert.throws(() => templateFiles('autre', 'a'), { code: 'invalid_template' });
});

/** Cible simulée qui exécute VRAIMENT le programme du pilote sur cette machine, dans un dossier temporaire. */
async function localTarget(t) {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'olo-pm-'));
  // `t.after` et non `afterEach` : ce dernier s'exécute aussi après chaque sous-test de la suite de conformité.
  t.after(() => fs.rm(baseDir, { recursive: true, force: true }));
  const current = path.join(baseDir, 'web', 'releases', OLD);
  await fs.mkdir(current, { recursive: true });
  await fs.symlink(`releases/${OLD}`, path.join(baseDir, 'web', 'current'));
  const exec = (_t, command, { stdin } = {}) => new Promise((resolve) => {
    const child = spawn('bash', ['-c', command.replace(/^bash -lc/, 'bash -c')]);
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
  const ctx = { connectors: { ssh: { exec } }, federation: { resolve: async () => ({ osType: 'linux', host: 'h', port: 22, username: 'u', password: 'p' }) } };
  const instance = { id: 'i', config: { hostRef: 'h1', baseDir } };
  const handle = (access = 'write') => makeHandle({ ref: 'mount:x', access }, createDriver(ctx, instance, 'web'));
  return { baseDir, current, handle };
}

test('pilote du projet monté : suite de conformité du gestionnaire de fichiers', async (t) => {
  const { handle } = await localTarget(t);
  await conformance(t, async () => handle());
});

test('pilote : .env et node_modules cachés, liens jamais suivis, binaire de plusieurs blocs intact', async (t) => {
  const { baseDir, current, handle } = await localTarget(t);
  await fs.writeFile(path.join(baseDir, 'secret.txt'), 'dehors');
  await fs.writeFile(path.join(baseDir, 'web', '.env.shared'), 'S=1');
  await fs.symlink('../../.env.shared', path.join(current, '.env'));
  await fs.symlink(baseDir, path.join(current, 'sortie'));
  await fs.mkdir(path.join(current, 'node_modules'));
  await fs.writeFile(path.join(current, 'run.sh'), 'x', { mode: 0o755 });
  const h = handle();
  assert.deepEqual((await h.listAll('')).map((e) => [e.name, e.type]), [['run.sh', 'file'], ['sortie', 'link']]);
  for (const p of ['.env', 'node_modules', 'sortie/secret.txt']) await assert.rejects(h.stat(p), (e) => ['NOT_FOUND', 'NOT_DIR'].includes(e.code), p);
  await assert.rejects(h.write('.env', Readable.from([Buffer.from('X=1')]), { overwrite: true }), { code: 'FORBIDDEN' });
  await assert.rejects(h.read('sortie'), { code: 'FORBIDDEN' });
  const data = Buffer.alloc(2 * CHUNK + 123, 0).map((_, i) => i % 251);
  await h.write('gros.bin', Readable.from([data.subarray(0, 700_000), data.subarray(700_000)]));
  const chunks = [];
  for await (const c of (await h.read('gros.bin')).stream) chunks.push(c);
  assert.ok(Buffer.concat(chunks).equals(data));
  await h.write('run.sh', Readable.from([Buffer.from('y')]), { overwrite: true });
  assert.equal((await fs.stat(path.join(current, 'run.sh'))).mode & 0o777, 0o755, 'droits conservés');
  await h.remove('sortie');
  assert.equal(await fs.readFile(path.join(baseDir, 'secret.txt'), 'utf8'), 'dehors');
});

test('création par modèle : nom pris refusé, fichiers écrits sans archive, échec sans trace', async () => {
  const { ssh, op, viewer, call, wait } = await setup();
  assert.equal((await call('POST', '/apps', viewer, { app: 'neuf', template: 'http' })).statusCode, 403);
  assert.equal((await call('POST', '/apps', op, { app: 'web', template: 'http' })).statusCode, 409, 'processus existant');
  assert.equal((await call('POST', '/apps', op, { app: 'neuf', template: 'autre' })).statusCode, 400);
  // La fausse cible ne voit jamais « neuf » en ligne : le contrôle de santé échoue.
  const r = await wait(await call('POST', '/apps', op, { app: 'neuf', template: 'http' }));
  assert.deepEqual([r.kind, r.status, r.code], ['create', 'failed', 'UNHEALTHY'], r.log);
  const written = ssh.w.calls.filter((c) => c.stdin).map((c) => String(c.stdin));
  assert.ok(written.some((x) => x.includes('"name": "neuf"')) && written.some((x) => x.includes('createServer')));
  assert.ok(!ssh.w.calls.some((c) => c.command.includes('unzip -q')));
  assert.ok(ssh.w.calls.at(-1).command.includes('rm -rf') && ssh.w.calls.at(-1).command.includes('/srv/ologicos-apps/neuf'));
});

test('montage : opt-in par projet, visible par l’administrateur seul, retiré au démontage', async () => {
  const { app, admin, op, viewer, call } = await setup({ db: fakeDb() });
  const storages = async (headers) => (await app.inject({ url: '/api/modules/file-manager/storages', headers })).json().storages.filter((s) => s.kind === 'mount');
  assert.deepEqual(await storages(admin), []);
  assert.equal((await call('PUT', '/apps/web/mount', viewer, { enabled: true })).statusCode, 403);
  const r = await call('PUT', '/apps/web/mount', op, { enabled: true });
  assert.equal(r.statusCode, 200, r.body);
  const [mounted] = await storages(admin);
  assert.deepEqual([mounted.name, mounted.type, mounted.access], ['web · Node', 'project', 'write']);
  assert.match(mounted.ref, /^mount:nodejs-pm2:[^:]+:[a-f0-9]{6}$/);
  assert.deepEqual(await storages(op), [], 'fermé aux opérateurs par défaut');
  assert.equal((await call('GET', '/overview', admin)).json().apps[0].mounted, true);
  await call('PUT', '/apps/web/mount', op, { enabled: false });
  assert.deepEqual(await storages(admin), []);
});

test('sortie des opérations : codes couleur retirés, même coupés entre deux blocs', async () => {
  const op = startOperation({ db: {} }, { id: 'ansi' }, { kind: 'deploy', app: 'a' }, async ({ write }) => {
    write('\u001b[33m[PM2][WARN] \u001b[39mdémarrage\n\u001b[1'); write('m│ online\u001b[22m\n');
  });
  await op.done;
  assert.equal(op.log, '[PM2][WARN] démarrage\n│ online\n');
});

// ── Chargement depuis GitHub ────────────────────────────────────────────────────────────────
const TOKEN = `github_pat_${'a'.repeat(40)}`;
const ARCHIVE = 'https://codeload.github.com/o/r/legacy.zip/x?token=temporaire';

/** Faux GitHub : mêmes statuts, redirection vers codeload comprise. */
function fakeGithub() {
  const g = { calls: [], sha: 'a'.repeat(40), pkg: { scripts: { start: 'node server.js', build: 'tsc' } }, private: true, location: ARCHIVE };
  const reply = (status, body, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers, body });
  return {
    g,
    request: async ({ url, headers }) => {
      g.calls.push({ url, auth: headers.authorization ?? null });
      if (url === ARCHIVE) return reply(200, makeZip([{ name: 'o-r-abc/package.json', data: JSON.stringify(g.pkg) }, { name: 'o-r-abc/server.js' }]));
      if (g.private && headers.authorization !== `Bearer ${TOKEN}`) return reply(404, {});
      if (url.endsWith('/repos/o/r')) return reply(200, { default_branch: 'main' });
      if (url.endsWith('/releases/latest')) return g.release ? reply(200, { tag_name: g.release }) : reply(404, {});
      if (url.includes('/commits/')) return url.endsWith('/commits/absente') ? reply(422, '') : reply(200, g.sha);
      if (url.includes('/contents/')) return reply(200, JSON.stringify(g.pkg));
      return reply(302, Buffer.alloc(0), { location: g.location });
    },
  };
}

test('GitHub : adresses acceptées ou refusées, projet Node.js reconnu', () => {
  assert.deepEqual(parseRepo('o/r'), { repo: 'o/r', ref: null });
  assert.deepEqual(parseRepo('https://github.com/o/r.git/'), { repo: 'o/r', ref: null });
  assert.deepEqual(parseRepo('https://github.com/o/r/tree/feature/x'), { repo: 'o/r', ref: 'feature/x' });
  assert.equal(parseRepo('https://github.com/o/r/tree/dev', 'v1.0').ref, 'v1.0');
  for (const bad of ['', 'o', 'o/..', 'https://evil.example/o/r', 'http://github.com/o/r', 'git@github.com:o/r.git', 'o/r/blob/main', 'o/r?x=1']) assert.throws(() => parseRepo(bad), { code: 'invalid_repo' }, bad);
  for (const bad of ['a..b', '-x', 'a b', 'a?b']) assert.throws(() => parseRepo('o/r', bad), { code: 'invalid_ref' }, bad);
  assertNodeProject({ main: 'server' }, ['server.js']);
  assertNodeProject({ scripts: { start: 'next start' } }, []);
  assertNodeProject({ main: 'dist/i.js', scripts: { build: 'tsc' } }, ['src/i.ts']);
  for (const pkg of [{}, { scripts: { build: 'vite build' } }, { main: '../x.js' }]) assert.throws(() => assertNodeProject(pkg, ['src/a.js']), { code: 'not_node_project' });
});

test('GitHub : redirection vers un autre hôte refusée, jeton jamais transmis à l’archive', async () => {
  const rest = fakeGithub();
  const get = () => downloadZip({ connectors: { rest } }, { repo: 'o/r', sha: rest.g.sha, token: TOKEN });
  await get();
  assert.deepEqual(rest.g.calls.map((c) => c.auth), [`Bearer ${TOKEN}`, null]);
  for (const location of ['https://evil.example/x.zip', 'http://codeload.github.com/x', 'nimporte']) {
    rest.g.location = location;
    await assert.rejects(get(), { code: 'github_unreachable' }, location);
  }
});

test('GitHub : dépôt renommé suivi sur l’API seulement', async () => {
  const rest = fakeGithub();
  const request = rest.request;
  let to = 'https://api.github.com/repositories/1/zipball/x';
  rest.request = async (o) => (o.url.includes('/repos/o/ancien/') ? { status: 301, ok: false, headers: { location: to }, body: Buffer.alloc(0) } : request(o));
  const get = () => downloadZip({ connectors: { rest } }, { repo: 'o/ancien', sha: rest.g.sha, token: TOKEN });
  await get();
  assert.deepEqual(rest.g.calls.map((c) => c.auth), [`Bearer ${TOKEN}`, null]);
  rest.g.calls.length = 0;
  to = 'https://evil.example/repositories/1';
  await assert.rejects(get(), { code: 'github_unreachable' });
  assert.equal(rest.g.calls.length, 0, 'le jeton ne part pas vers un autre hôte');
});

test('GitHub : dépôt privé chargé, jeton scellé et jamais exposé, mise à jour, source oubliée après un ZIP', async () => {
  const db = fakeDb();
  const rest = fakeGithub();
  const { ssh, admin, op, viewer, call, wait } = await setup({ db, rest });
  const load = (headers, payload) => call('POST', '/apps/web/github', headers, payload);
  const update = (payload = {}) => call('POST', '/apps/web/github/update', op, payload);
  const source = async () => (await call('GET', '/overview', admin)).json().apps[0].source;

  assert.equal((await load(viewer, { repo: 'o/r' })).statusCode, 403);
  assert.equal((await load(op, { repo: 'https://evil.example/o/r' })).statusCode, 400);
  assert.equal((await update()).statusCode, 409, 'aucune source mémorisée');
  assert.equal((await wait(await load(op, { repo: 'o/r' }))).code, 'repo_not_found', 'privé sans jeton');

  const done = await wait(await load(op, { repo: 'o/r', token: TOKEN }));
  assert.equal(done.status, 'ok', `${done.code} ${done.log}`);
  assert.deepEqual(await source(), { repo: 'o/r', ref: 'main', sha: rest.g.sha, tag: null, hasToken: true, source: null });
  const commands = ssh.w.calls.map((c) => c.command).join('\n');
  assert.match(commands, /npm run .*build/, 'script de construction détecté');
  const exposed = [done.log, commands, ...ssh.w.calls.map((c) => String(c.stdin ?? '')), (await call('GET', '/overview', admin)).body].join('\n');
  assert.ok(!exposed.includes(TOKEN) && !exposed.includes('temporaire'));
  assert.ok(!JSON.stringify(await db.collection('mod_nodejs-pm2_sources').find({}).toArray()).includes(TOKEN));

  assert.equal((await update()).json().upToDate, true);
  rest.g.sha = 'b'.repeat(40);
  assert.equal((await wait(await update())).status, 'ok');
  assert.equal((await source()).sha, rest.g.sha);

  // Le jeton mémorisé ne suit pas un changement de dépôt.
  rest.g.calls.length = 0;
  await wait(await load(op, { repo: 'o/autre' }));
  assert.ok(rest.g.calls.length && rest.g.calls.every((c) => c.auth === null));

  const zip = makeZip([{ name: 'package.json', data: '{}' }]);
  assert.equal((await wait(await call('POST', '/apps/web/deploy', { ...op, 'content-type': 'application/octet-stream' }, zip))).status, 'ok');
  assert.equal(await source(), null);
});

test('GitHub : dépôt non Node.js refusé sans aucune écriture sur la cible', async () => {
  const rest = fakeGithub();
  rest.g.private = false;
  rest.g.pkg = { name: 'site' };
  const { ssh, op, call, wait } = await setup({ db: fakeDb(), rest });
  const run = async (payload) => wait(await call('POST', '/apps/neuf/github', op, payload));
  assert.equal((await run({ repo: 'o/r', ref: 'absente' })).code, 'invalid_ref');
  // Le faux dépôt contient server.js, pas index.js : ni point d'entrée ni script de démarrage.
  assert.equal((await run({ repo: 'o/r' })).code, 'not_node_project');
  assert.ok(!ssh.w.calls.some((c) => /mkdir|cat >|unzip|rm -rf/.test(c.command)));
});

test('GitHub : suivi de la dernière release', async () => {
  const rest = fakeGithub();
  rest.g.private = false;
  const { op, admin, call, wait } = await setup({ db: fakeDb(), rest });
  const load = async () => wait(await call('POST', '/apps/web/github', op, { repo: 'o/r', ref: '@release' }));
  const update = () => call('POST', '/apps/web/github/update', op, {});
  const source = async () => (await call('GET', '/overview', admin)).json().apps[0].source;

  assert.equal((await load()).code, 'no_release');
  rest.g.release = 'v1.0.0';
  assert.equal((await load()).status, 'ok');
  assert.ok(rest.g.calls.some((c) => c.url.endsWith('/commits/tags/v1.0.0')));
  assert.deepEqual(await source(), { repo: 'o/r', ref: '@release', sha: rest.g.sha, tag: 'v1.0.0', hasToken: false, source: null });
  assert.equal((await update()).json().upToDate, true);
  rest.g.release = 'v1.1.0';
  rest.g.sha = 'b'.repeat(40);
  assert.equal((await wait(await update())).status, 'ok');
  assert.equal((await source()).tag, 'v1.1.0');
});

test('mise à jour : les .env de la version en service sont conservés', () => {
  const app = mkdtempSync(join(tmpdir(), 'pm2-env-'));
  cleanups.push(() => rmSync(app, { recursive: true, force: true }));
  for (const d of ['shared', 'releases/old', 'releases/new']) mkdirSync(join(app, d), { recursive: true });
  const put = (f, c, t) => { writeFileSync(join(app, f), c); if (t) utimesSync(join(app, f), t, t); };
  put('shared/.env', 'A=ancien', 1000);
  put('releases/old/.env', 'A=serveur', 2000);
  put('releases/old/.env.local', 'L=1');
  put('releases/old/.env.example', 'ancien');
  put('releases/new/.env.example', 'nouveau');
  execFileSync('sh', ['-ec', keepEnvScript('old')], { cwd: join(app, 'releases/new') });
  const read = (f) => readFileSync(join(app, f), 'utf8');
  assert.equal(read('shared/.env'), 'A=serveur');
  assert.equal(read('releases/new/.env.local'), 'L=1');
  assert.equal(read('releases/new/.env.example'), 'nouveau');
  assert.equal(keepEnvScript(null), '');
});

/** Fausse API Gitea, avec un dépôt privé hors du périmètre de l'instance. */
function fakeGitea() {
  const g = { calls: [], sha: 'c'.repeat(40), pkg: { scripts: { start: 'node server.js' } } };
  const reply = (status, body) => ({ status, ok: status < 300, headers: {}, body });
  const entry = { full_name: 'o/r', owner: { login: 'o' }, name: 'r', private: true, default_branch: 'main' };
  return {
    g,
    request: async ({ url, headers, auth }) => {
      const u = new URL(url);
      g.calls.push({ url, token: auth?.token ?? headers?.authorization ?? null });
      if (auth?.token !== GITEA_TOKEN) return reply(401, {});
      const p = u.pathname.replace('/api/v1/', '');
      if (p === 'repos/o/r') return reply(200, entry);
      if (p === 'repos/o/r/branches') return reply(200, [{ name: 'main' }, { name: 'dev' }]);
      if (p === 'repos/o/r/releases') return reply(200, [{ tag_name: 'v2', name: 'Deux' }, { tag_name: 'v3-rc', draft: true }]);
      if (p === 'repos/o/r/releases/latest') return reply(200, { tag_name: 'v2' });
      if (p === 'repos/o/r/commits') return reply(200, [{ sha: g.sha }]);
      if (p === 'repos/o/r/contents/package.json') {
        const text = Buffer.from(JSON.stringify(g.pkg));
        return reply(200, { type: 'file', encoding: 'base64', size: text.length, content: text.toString('base64') });
      }
      if (p === `repos/o/r/archive/${g.sha}.zip`) return reply(200, makeZip([{ name: 'r/package.json', data: JSON.stringify(g.pkg) }, { name: 'r/server.js' }]));
      return reply(404, {});
    },
  };
}
const GITEA_TOKEN = 'f'.repeat(40);

test('dépôt Gitea : droits de l’appelant à la liaison, redéploiement, jeton jamais exposé', async () => {
  const db = fakeDb();
  const rest = fakeGitea();
  const { ssh, app, admin, op, viewer, call, wait, made } = await setup({ db, rest });
  const forge = (name, extra) => made(admin, 'gitea', name, { instanceName: name, baseUrl: 'http://forge.lan', token: GITEA_TOKEN, repos: 'o/r' }, extra);
  const shared = `gitea:${await forge('Forge')}`;
  const hidden = `gitea:${await forge('Forge privée', { visibility: 'private' })}`;
  const git = (path, headers) => app.inject({ method: 'GET', url: `/api/modules/nodejs-pm2/git${path}`, headers });
  const load = (headers, payload) => call('POST', '/apps/web/repository', headers, payload);
  const source = async () => (await call('GET', '/overview', admin)).json().apps[0].source;

  assert.equal((await git('/sources', viewer)).statusCode, 403);
  assert.deepEqual((await git('/sources', op)).json().sources.map((s) => s.ref), [shared]);
  assert.deepEqual((await git(`/repos?source=${shared}`, op)).json().repos.map((r) => r.fullName), ['o/r']);
  assert.deepEqual((await git(`/branches?source=${shared}&repo=o/r`, op)).json(), { defaultBranch: 'main', branches: ['main', 'dev'] });
  assert.deepEqual((await git(`/releases?source=${shared}&repo=o/r`, op)).json().releases.map((r) => r.tag), ['v2']);
  assert.equal((await git(`/releases?source=${hidden}&repo=o/r`, op)).statusCode, 404);
  assert.equal((await git(`/repos?source=${hidden}`, op)).statusCode, 404);
  assert.equal((await load(op, { source: hidden, repo: 'o/r' })).statusCode, 404);
  assert.equal((await load(op, { source: shared, repo: 'o/autre' })).statusCode, 404, 'hors du périmètre de l’instance');
  assert.equal((await load(viewer, { source: shared, repo: 'o/r' })).statusCode, 403);

  const done = await wait(await load(admin, { source: hidden, repo: 'o/r' }));
  assert.equal(done.status, 'ok', `${done.code} ${done.log}`);
  assert.deepEqual(await source(), { repo: 'o/r', ref: 'main', sha: rest.g.sha, tag: null, hasToken: false, source: hidden });

  // Qui gère l'application la redéploie, même sans voir l'instance privée.
  rest.g.sha = 'd'.repeat(40);
  assert.equal((await wait(await call('POST', '/apps/web/github/update', op, {}))).status, 'ok');
  assert.equal((await source()).sha, rest.g.sha);

  assert.equal((await wait(await load(admin, { source: hidden, repo: 'o/r', ref: '@release' }))).status, 'ok');
  assert.deepEqual([(await source()).ref, (await source()).tag], ['@release', 'v2']);

  const exposed = [done.log, ...ssh.w.calls.map((c) => `${c.command}${c.stdin ?? ''}`), (await call('GET', '/overview', admin)).body,
    JSON.stringify(await db.collection('mod_nodejs-pm2_sources').find({}).toArray())].join('\n');
  assert.ok(!exposed.includes(GITEA_TOKEN));
});
