// Outils MCP. ctx.instance est résolu et autorisé par le cœur ; les erreurs exposées sont des codes.
import { openEnv } from './env.js';
import { collect } from './collect.js';
import { stateOf, loadLatest } from './state.js';
import { perform } from './actions.js';
import { VmwError } from './soap.js';
import * as VM from './vm.js';
import * as P from './provision.js';
import * as H from './host.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };
const invalid = () => { throw new VmwError('invalid_input'); };

async function fresh(ctx) {
  const st = stateOf(ctx.instance.id);
  if (!st.snapshot?.hosts || Date.now() - st.lastAt > 60_000) await collect(ctx.instance, ctx, { signal: ctx.signal, force: true });
  return (await loadLatest(ctx, ctx.instance.id)) ?? null;
}

const read = (fn) => (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, ...await fn(await openEnv(ctx, ctx.instance, { signal: ctx.signal }), args) }));
const change = (action, target, fn) => (args, ctx) => guard(async () => ({
  instanceId: ctx.instance.id, ...await perform(ctx, ctx.instance, `mcp.${action}`, target(args), (env) => fn(env, args), { signal: ctx.signal }),
}));
const fields = (args) => Object.fromEntries(Object.entries(args).filter(([k, v]) => v !== undefined && !['instanceId', 'instanceIds', 'vm', 'host', 'action', 'key'].includes(k)));

export const getSummary = (_a, ctx) => guard(async () => {
  const s = await fresh(ctx);
  return { instanceId: ctx.instance.id, name: ctx.instance.name, status: s?.status ?? 'unknown', error: s?.error, product: s?.product, license: s?.license, totals: s?.totals, alerts: s?.alerts ?? [], hosts: (s?.hosts ?? []).map(({ id, name, connection, maintenance, cpuPct, memPct, uptimeSec, vmCount, health }) => ({ id, name, connection, maintenance, cpuPct, memPct, uptimeSec, vmCount, health })) };
});
export const listVms = (args, ctx) => guard(async () => {
  const s = await fresh(ctx);
  const vms = (s?.vms ?? []).filter((v) => !v.template && (!args.status || v.status === args.status) && (!args.host || v.host === args.host));
  return { instanceId: ctx.instance.id, total: vms.length, vms: vms.slice(0, Math.min(Number(args.limit) || 100, 500)).map(({ id, name, host, status, cpus, memMb, cpuPct, memPct, ip, guestOs }) => ({ id, name, host, status, cpus, memMb, cpuPct, memPct, ip, guestOs })) };
});
export const listDatastores = (_a, ctx) => guard(async () => ({ instanceId: ctx.instance.id, datastores: (await fresh(ctx))?.datastores ?? [] }));
export const listTasks = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, tasks: ((await fresh(ctx))?.tasks ?? []).filter((t) => !args.errorsOnly || t.state === 'error').slice(0, 20) }));

export const getVm = read((env, a) => VM.getVm(env, a.vm));
export const getCreateOptions = read((env, a) => P.createOptions(env, a.host));
export const getHostConfig = read((env, a) => H.getHostConfig(env, a.host));
export const listIsos = read(async (env, a) => ({ isos: await H.listIsos(env, a.datastore) }));

export const vmPower = change('vm.power', (a) => `vm:${a.vm}:${a.action}`, (env, a) => VM.power(env, a.vm, a.action));
export const createSnapshot = change('snapshot.create', (a) => `vm:${a.vm}:${a.name}`, (env, a) => VM.createSnapshot(env, a.vm, fields(a)));
export const manageSnapshot = change('snapshot.manage', (a) => `vm:${a.vm}:${a.snapshot}:${a.action}`, (env, a) => (a.action === 'revert'
  ? VM.revertSnapshot(env, a.vm, a.snapshot) : a.action === 'remove' ? VM.removeSnapshot(env, a.vm, a.snapshot, { children: a.children }) : invalid()));
export const createVm = change('vm.create', (a) => a.name, (env, a) => P.createVm(env, { ...fields(a), host: a.host }));
export const updateVm = change('vm.update', (a) => `vm:${a.vm}`, (env, a) => VM.updateVm(env, a.vm, fields(a)));
export const manageDisk = change('disk', (a) => `vm:${a.vm}:${a.action}:${a.key ?? ''}`, (env, a) => {
  if (a.action === 'add') return VM.addDisk(env, a.vm, fields(a));
  if (a.action === 'cdrom') return VM.setCdrom(env, a.vm, { iso: a.iso ?? null });
  if (a.key === undefined) return invalid();
  if (a.action === 'grow') return VM.growDisk(env, a.vm, a.key, fields(a));
  if (a.action === 'detach' || a.action === 'destroy') return VM.removeDisk(env, a.vm, a.key, { destroy: a.action === 'destroy' });
  return invalid();
});
export const manageNic = change('nic', (a) => `vm:${a.vm}:${a.action}:${a.key ?? ''}`, (env, a) => {
  if (a.action === 'add') return VM.addNic(env, a.vm, fields(a));
  if (a.key === undefined) return invalid();
  return a.action === 'update' ? VM.updateNic(env, a.vm, a.key, fields(a)) : a.action === 'remove' ? VM.removeNic(env, a.vm, a.key) : invalid();
});
export const deleteVm = change('vm.delete', (a) => `vm:${a.vm}`, (env, a) => VM.deleteVm(env, a.vm, a.confirmName));

export const hostMaintenance = change('host.maintenance', (a) => `host:${a.host}:${a.enabled}`, (env, a) => H.setMaintenance(env, a.host, a.enabled));
export const hostPower = change('host.power', (a) => `host:${a.host}:${a.action}`, (env, a) => H.hostPower(env, a.host, a.action, a.confirmName));
export const manageHostNetwork = change('host.network', (a) => `host:${a.host}:${a.action}:${a.name}`, (env, a) => {
  const rest = fields(a);
  const ops = {
    'add-vswitch': () => H.addVswitch(env, a.host, rest),
    'update-vswitch': () => H.updateVswitch(env, a.host, a.name, rest),
    'remove-vswitch': () => H.removeVswitch(env, a.host, a.name),
    'add-portgroup': () => H.addPortgroup(env, a.host, rest),
    'update-portgroup': () => H.updatePortgroup(env, a.host, a.name, rest),
    'remove-portgroup': () => H.removePortgroup(env, a.host, a.name),
  };
  return Object.hasOwn(ops, a.action) ? ops[a.action]() : invalid();
});
export const manageService = change('service', (a) => `host:${a.host}:${a.service}:${a.action}`, (env, a) => H.serviceAction(env, a.host, a.service, a.action));
export const setNtp = change('host.ntp', (a) => `host:${a.host}`, (env, a) => H.setNtp(env, a.host, a.servers));
export const setAutostart = change('host.autostart', (a) => `host:${a.host}:${a.vm ?? ''}`, (env, a) => H.setAutostart(env, a.host, { enabled: a.enabled, vm: a.vm, start: a.start, order: a.order, delaySec: a.delaySec }));
export const rescanStorage = change('storage.rescan', (a) => `host:${a.host}`, (env, a) => H.rescan(env, a.host));

/** Faits de topologie (factsVersion 1) : hôtes (hyperviseurs) et VM. */
export const getTopologyFacts = (_a, ctx) => guard(async () => {
  const s = await fresh(ctx);
  const target = String(ctx.instance.config?.host ?? '');
  const single = (s?.hosts ?? []).length === 1 && /^\d{1,3}(\.\d{1,3}){3}$/.test(target);
  return {
    factsVersion: 1, priority: 60, ts: Date.now(),
    devices: (s?.hosts ?? []).map((h) => ({ key: `node:${h.id}`, role: 'hypervisor', name: h.name, macs: [], ips: single ? [target] : [], status: h.connection === 'connected' ? 'up' : 'down', meta: { cluster: ctx.instance.name } })),
    guests: (s?.vms ?? []).filter((v) => !v.template).slice(0, 1000).map((v) => ({ hostKey: `node:${v.host}`, vmid: v.id, type: 'qemu', name: v.name, macs: [], ips: v.ip ? [v.ip] : [], status: v.status === 'running' ? 'up' : 'down' })),
  };
});
