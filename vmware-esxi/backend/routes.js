import { PassThrough } from 'node:stream';
import { createClient } from './session.js';
import { openEnv, forgetHostKey } from './env.js';
import { collect, readInventory } from './collect.js';
import { stateOf, loadLatest, loadHistory } from './state.js';
import { taskInfo } from './inventory.js';
import { perform } from './actions.js';
import { VmwError, str } from './soap.js';
import * as VM from './vm.js';
import * as P from './provision.js';
import * as H from './host.js';
import * as V from './validate.js';

const MASK = '********';
const BAD = new Set(['invalid_input', 'invalid_target', 'invalid_request']);
const CONFLICT = new Set(['SSH_NOT_CONFIGURED', 'RESTRICTED', 'name_mismatch', 'name_taken', 'vm_running', 'disk_shrink', 'no_free_slot', 'management_network', 'protected_service', 'not_in_maintenance', 'invalid_power_state', 'invalid_state', 'tools_unavailable', 'in_use', 'busy', 'unsupported', 'no_space', 'no_resources']);

// Code seulement : jamais le message du serveur ni de secret.
function toHttp(e) {
  const statusCode = BAD.has(e.code) ? 400 : CONFLICT.has(e.code) ? 409 : e.code === 'NOT_FOUND' ? 404 : e.code === 'FORBIDDEN' ? 403 : 502;
  return Object.assign(new Error(e.code ?? 'error'), { statusCode });
}

const s = (max = 80) => ({ type: 'string', maxLength: max });
const params = (...names) => ({ type: 'object', required: ['id', ...names], properties: Object.fromEntries(['id', ...names].map((n) => [n, s(128)])) });
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const strs = { type: 'array', maxItems: 32, items: s(253) };

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = router.requireRole('admin', 'operator');
  const admin = router.requireRole('admin');
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  const guard = async (fn) => { try { return await fn(); } catch (e) { if (e instanceof VmwError) throw toHttp(e); throw e; } };
  const base = '/instances/:id';

  /** Lecture directe sur vSphere. */
  const read = (url, names, fn, opts = {}) => router.get(`${base}${url}`, { schema: { params: params(...names) }, ...opts }, async (req) => {
    const inst = await getInstance(req.params.id); // 404 si l'instance n'appartient pas au module
    return guard(async () => fn(await openEnv(ctx, inst), req));
  });
  /** Modification : rôle vérifié, auditée. */
  const change = (method, url, names, { body, querystring, role = act }, action, target, fn) => router[method](`${base}${url}`,
    { schema: { params: params(...names), ...(body ? { body } : {}), ...(querystring ? { querystring } : {}) }, preHandler: role },
    async (req) => {
      const inst = await getInstance(req.params.id);
      return guard(() => perform(ctx, inst, action, target(req), (env) => fn(env, req), { userId: userOf(req) }));
    });

  // ── Instantané & historique (mémoire/Mongo, aucun appel vSphere) ─────────────────────────────
  router.get(`${base}/latest`, { schema: { params: params() } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { instanceId: inst.id, snapshot: await loadLatest(ctx, inst.id) };
  });
  router.get(`${base}/history`, { schema: { params: params(), querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 120, default: 60 } } } } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { instanceId: inst.id, samples: await loadHistory(ctx, inst.id, req.query.limit) };
  });
  router.post(`${base}/refresh`, { schema: { params: params() }, preHandler: act }, async (req) => {
    const inst = await getInstance(req.params.id);
    if (!inst.enabled) throw Object.assign(new Error('Instance désactivée'), { statusCode: 409 });
    const r = await collect(inst, ctx, { force: true });
    return { status: r.status, snapshot: stateOf(inst.id).snapshot };
  });

  // ── VM ───────────────────────────────────────────────────────────────────────────────────────
  const vm = '/vms/:vm';
  const onVm = (suffix = '') => (req) => `vm:${req.params.vm}${suffix && `:${req.params[suffix]}`}`;
  const keyOf = (req) => { const k = Number(req.params.key); if (!Number.isInteger(k)) throw new VmwError('invalid_input'); return k; };

  read(vm, ['vm'], (env, req) => VM.getVm(env, req.params.vm));
  read('/hosts/:host/create-options', ['host'], (env, req) => P.createOptions(env, req.params.host), { preHandler: act });
  read('/datastores/:ds/isos', ['ds'], (env, req) => H.listIsos(env, req.params.ds).then((isos) => ({ isos })), { preHandler: act });
  read('/tasks/:task', ['task'], async (env, req) => { const t = await taskInfo(env.client, V.ref(req.params.task)); return { state: t.state, progress: t.progress, error: t.error }; });

  change('post', '/vms', [], { body: obj({ name: s(), host: s(), datastore: s(), guestId: s(), firmware: s(8), cpus: int, coresPerSocket: int, memoryMiB: int, diskGiB: int, diskMode: s(16), network: s(), adapter: s(16), scsi: s(16), iso: s(400), notes: s(4000), start: bool }, ['name', 'host', 'datastore']) },
    'vm.create', (req) => req.body.name, (env, req) => P.createVm(env, req.body));
  change('post', `${vm}/power/:action`, ['vm', 'action'], {}, 'vm.power', onVm('action'), (env, req) => VM.power(env, req.params.vm, req.params.action));
  change('post', `${vm}/snapshots`, ['vm'], { body: obj({ name: s(), description: s(500), memory: bool, quiesce: bool }, ['name']) },
    'snapshot.create', onVm(), (env, req) => VM.createSnapshot(env, req.params.vm, req.body));
  change('post', `${vm}/snapshots/:snapshot/revert`, ['vm', 'snapshot'], {}, 'snapshot.revert', onVm('snapshot'), (env, req) => VM.revertSnapshot(env, req.params.vm, req.params.snapshot));
  change('delete', `${vm}/snapshots/:snapshot`, ['vm', 'snapshot'], { querystring: obj({ children: bool }) },
    'snapshot.remove', onVm('snapshot'), (env, req) => VM.removeSnapshot(env, req.params.vm, req.params.snapshot, req.query));
  change('put', `${vm}/config`, ['vm'], { body: obj({ cpus: int, coresPerSocket: int, memoryMiB: int, notes: s(4000) }) },
    'vm.update', onVm(), (env, req) => VM.updateVm(env, req.params.vm, req.body));
  change('post', `${vm}/disks`, ['vm'], { body: obj({ sizeGiB: int, diskMode: s(16) }, ['sizeGiB']) }, 'disk.add', onVm(), (env, req) => VM.addDisk(env, req.params.vm, req.body));
  change('put', `${vm}/disks/:key`, ['vm', 'key'], { body: obj({ sizeGiB: int }, ['sizeGiB']) }, 'disk.grow', onVm('key'), (env, req) => VM.growDisk(env, req.params.vm, keyOf(req), req.body));
  change('delete', `${vm}/disks/:key`, ['vm', 'key'], { querystring: obj({ destroy: bool }) }, 'disk.remove', onVm('key'), (env, req) => VM.removeDisk(env, req.params.vm, keyOf(req), req.query));
  change('post', `${vm}/nics`, ['vm'], { body: obj({ network: s(), adapter: s(16) }, ['network']) }, 'nic.add', onVm(), (env, req) => VM.addNic(env, req.params.vm, req.body));
  change('put', `${vm}/nics/:key`, ['vm', 'key'], { body: obj({ network: s(), connected: bool }) }, 'nic.update', onVm('key'), (env, req) => VM.updateNic(env, req.params.vm, keyOf(req), req.body));
  change('delete', `${vm}/nics/:key`, ['vm', 'key'], {}, 'nic.remove', onVm('key'), (env, req) => VM.removeNic(env, req.params.vm, keyOf(req)));
  change('put', `${vm}/cdrom`, ['vm'], { body: obj({ iso: { type: ['string', 'null'], maxLength: 400 } }, ['iso']) }, 'cdrom.set', onVm(), (env, req) => VM.setCdrom(env, req.params.vm, req.body));
  change('delete', vm, ['vm'], { role: admin, querystring: obj({ confirmName: s(255) }, ['confirmName']) }, 'vm.delete', onVm(), (env, req) => VM.deleteVm(env, req.params.vm, req.query.confirmName));

  // ── Hôte ─────────────────────────────────────────────────────────────────────────────────────
  const host = '/hosts/:host';
  const onHost = (suffix) => (req) => `host:${req.params.host}${suffix ? `:${req.params[suffix] ?? req.body?.[suffix] ?? ''}` : ''}`;

  read(`${host}/config`, ['host'], (env, req) => H.getHostConfig(env, req.params.host));
  change('post', `${host}/maintenance`, ['host'], { body: obj({ enabled: bool }, ['enabled']) }, 'host.maintenance', onHost('enabled'), (env, req) => H.setMaintenance(env, req.params.host, req.body.enabled));
  change('post', `${host}/power/:action`, ['host', 'action'], { role: admin, body: obj({ confirmName: s(255) }, ['confirmName']) }, 'host.power', onHost('action'), (env, req) => H.hostPower(env, req.params.host, req.params.action, req.body.confirmName));
  change('post', `${host}/vswitches`, ['host'], { role: admin, body: obj({ name: s(), mtu: int, uplinks: strs }, ['name']) }, 'vswitch.add', onHost('name'), (env, req) => H.addVswitch(env, req.params.host, req.body));
  change('put', `${host}/vswitches/:name`, ['host', 'name'], { role: admin, body: obj({ mtu: int, uplinks: strs }) }, 'vswitch.update', onHost('name'), (env, req) => H.updateVswitch(env, req.params.host, req.params.name, req.body));
  change('delete', `${host}/vswitches/:name`, ['host', 'name'], { role: admin }, 'vswitch.remove', onHost('name'), (env, req) => H.removeVswitch(env, req.params.host, req.params.name));
  change('post', `${host}/portgroups`, ['host'], { role: admin, body: obj({ name: s(), vswitch: s(), vlan: int }, ['name', 'vswitch']) }, 'portgroup.add', onHost('name'), (env, req) => H.addPortgroup(env, req.params.host, req.body));
  change('put', `${host}/portgroups/:name`, ['host', 'name'], { role: admin, body: obj({ vlan: int }, ['vlan']) }, 'portgroup.update', onHost('name'), (env, req) => H.updatePortgroup(env, req.params.host, req.params.name, req.body));
  change('delete', `${host}/portgroups/:name`, ['host', 'name'], { role: admin }, 'portgroup.remove', onHost('name'), (env, req) => H.removePortgroup(env, req.params.host, req.params.name));
  change('post', `${host}/rescan`, ['host'], {}, 'storage.rescan', onHost(), (env, req) => H.rescan(env, req.params.host));
  change('post', `${host}/services/:service/:action`, ['host', 'service', 'action'], { role: admin }, 'service.action', (req) => `host:${req.params.host}:${req.params.service}:${req.params.action}`, (env, req) => H.serviceAction(env, req.params.host, req.params.service, req.params.action));
  change('put', `${host}/ntp`, ['host'], { role: admin, body: obj({ servers: strs }, ['servers']) }, 'host.ntp', onHost(), (env, req) => H.setNtp(env, req.params.host, req.body.servers));
  change('put', `${host}/autostart`, ['host'], { body: obj({ enabled: bool, vm: s(), start: bool, order: int, delaySec: int }) }, 'host.autostart', onHost('vm'), (env, req) => H.setAutostart(env, req.params.host, req.body));
  router.delete(`${base}/ssh-host-key`, { schema: { params: params() }, preHandler: admin }, async (req) => {
    const inst = await getInstance(req.params.id);
    await forgetHostKey({ ctx, instance: inst, cfg: inst.config });
    return { ok: true };
  });

  // ── Envoi d'ISO : le corps est transmis en flux à l'hôte, jamais mis en mémoire ──────────────
  router.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));
  router.post(`${base}/datastores/:ds/iso`, { schema: { params: params('ds'), querystring: obj({ name: s(132) }, ['name']) }, preHandler: act }, async (req, reply) => {
    const inst = await getInstance(req.params.id);
    const raw = req.body;
    if (!raw || typeof raw.pipe !== 'function') return reply.code(415).send({ error: 'invalid_input', message: 'invalid_input' });
    const stream = new PassThrough();
    stream.on('error', () => {});
    raw.pipe(stream);
    const ac = new AbortController();
    const gone = () => { if (!raw.complete) { ac.abort(); stream.destroy(); } };
    reply.raw.once('close', gone);
    const size = Number(req.headers['content-length']);
    try {
      return await guard(() => perform(ctx, inst, 'iso.upload', `${req.params.ds}:${req.query.name}`,
        (env) => H.uploadIso(env, req.params.ds, req.query.name, stream, { size: Number.isSafeInteger(size) ? size : null, signal: ac.signal }), { userId: userOf(req) }));
    } finally {
      reply.raw.off('close', gone);
      raw.unpipe(stream);
      stream.destroy();
      raw.resume();
    }
  });

  // ── Test de connexion (formulaire non enregistré) ────────────────────────────────────────────
  // admin uniquement : fait contacter un hôte arbitraire au serveur avec des identifiants saisis.
  router.post('/test-connection', {
    preHandler: admin,
    schema: { body: obj({ instanceId: s(64), host: s(253), port: { type: 'integer', minimum: 1, maximum: 65535 }, username: s(128), password: s(256), ignoreSslErrors: bool }, ['host']) },
  }, async (req) => {
    const cfg = { ...req.body };
    const blank = (v) => !v || v === MASK;
    if ((blank(cfg.username) || blank(cfg.password)) && cfg.instanceId) {
      const stored = await getInstance(cfg.instanceId);
      // Les secrets stockés ne sont réutilisés que si la cible n'a pas changé.
      if (cfg.host !== stored.config.host || Number(cfg.port ?? 443) !== Number(stored.config.port ?? 443)) return { ok: false, error: 'invalid_input' };
      if (blank(cfg.username)) cfg.username = stored.config.username;
      if (blank(cfg.password)) cfg.password = stored.config.password;
    }
    let client;
    try {
      client = await createClient(cfg, ctx, { timeoutMs: 10_000, temporary: true });
      const { hosts, vms } = await readInventory(client);
      if (!hosts.length) return { ok: false, error: 'NO_RESOURCES' };
      return { ok: true, version: str(client.content.about?.fullName), vcenter: client.isVCenter, hosts: hosts.length, vms: vms.ok ? vms.v.filter((v) => !v.template).length : 0 };
    } catch (e) {
      return { ok: false, error: e.code ?? 'error' };
    } finally {
      await client?.close();
    }
  });
}
