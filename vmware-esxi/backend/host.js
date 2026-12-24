// Configuration de l'hôte : maintenance, alimentation, réseau standard, stockage/ISO, services, NTP, démarrage auto.
import { retrieve, retrieveOne, ancestors, waitTask } from './inventory.js';
import { VmwError, arr, items, str, num, bool, moref } from './soap.js';
import { write, startTask, q } from './env.js';
import * as V from './validate.js';

const UPLOAD_MS = 2 * 3600_000;
const PROTECTED_SERVICES = new Set(['vpxa']); // l'arrêter couperait le pilotage par vCenter
const INIT_SCRIPTS = { 'TSM-SSH': 'SSH', TSM: 'ESXShell', ntpd: 'ntpd' };

const hostRef = (id) => moref('HostSystem', V.ref(id));

async function manager(client, hostId, name) {
  const p = await retrieveOne(client, 'HostSystem', V.ref(hostId), [`configManager.${name}`]);
  const v = p[`configManager.${name}`];
  if (!v) throw new VmwError('unsupported');
  return moref(v['@type'], str(v));
}

export async function getHostConfig({ client }, hostId) {
  const p = await retrieveOne(client, 'HostSystem', V.ref(hostId), ['name', 'runtime.inMaintenanceMode', 'config.network', 'config.service', 'config.dateTimeInfo', 'config.autoStart', 'vm']);
  const net = p['config.network'] ?? {};
  const protectedGroups = new Set(arr(net.vnic).map((n) => str(n.portgroup)).filter(Boolean));
  const vms = await retrieve(client, 'VirtualMachine', items(p.vm).map(str), ['name', 'config.template']);
  const auto = p['config.autoStart'];
  const autoByVm = new Map(arr(auto?.powerInfo).map((i) => [str(i.key), i]));
  const portgroups = arr(net.portgroup).map((g) => ({ name: str(g.spec?.name), vlan: num(g.spec?.vlanId), vswitch: str(g.spec?.vswitchName), management: protectedGroups.has(str(g.spec?.name)) }));
  return {
    host: hostId, name: str(p.name), maintenance: bool(p['runtime.inMaintenanceMode']),
    nics: arr(net.pnic).map((n) => ({ device: str(n.device), mac: str(n.mac), speedMb: num(n.linkSpeed?.speedMb) })),
    vswitches: arr(net.vswitch).map((v) => ({
      name: str(v.name), mtu: num(v.mtu), ports: num(v.spec?.numPorts),
      uplinks: arr(v.spec?.bridge?.nicDevice).map(str),
      management: portgroups.some((g) => g.vswitch === str(v.name) && g.management),
    })),
    portgroups,
    services: arr(p['config.service']?.service).map((s) => ({ id: str(s.key), label: str(s.label), running: bool(s.running), policy: str(s.policy), protected: PROTECTED_SERVICES.has(str(s.key)) })),
    ntp: arr(p['config.dateTimeInfo']?.ntpConfig?.server).map(str),
    autostart: {
      enabled: bool(auto?.defaults?.enabled),
      vms: vms.filter((v) => !bool(v.props['config.template'])).map((v) => {
        const i = autoByVm.get(v.ref);
        return { vm: v.ref, name: str(v.props.name), enabled: str(i?.startAction) === 'powerOn', order: num(i?.startOrder) ?? -1, delaySec: num(i?.startDelay) ?? -1 };
      }),
    },
  };
}

// ── Maintenance et alimentation ──────────────────────────────────────────────────────────────────
export async function setMaintenance(env, hostId, enabled) {
  const target = hostRef(hostId);
  return write(env,
    () => startTask(env.client, enabled ? 'EnterMaintenanceMode_Task' : 'ExitMaintenanceMode_Task', target, { timeout: 0 }),
    async (run) => { await run(`esxcli system maintenanceMode set --enable ${enabled ? 'true' : 'false'}`, { timeoutMs: 300_000 }); return {}; });
}

export async function hostPower(env, hostId, action, confirmName) {
  V.oneOf(action, ['reboot', 'shutdown']);
  const p = await retrieveOne(env.client, 'HostSystem', V.ref(hostId), ['name', 'runtime.inMaintenanceMode']);
  if (confirmName !== str(p.name)) throw new VmwError('name_mismatch');
  if (!bool(p['runtime.inMaintenanceMode'])) throw new VmwError('not_in_maintenance');
  return write(env,
    () => startTask(env.client, action === 'reboot' ? 'RebootHost_Task' : 'ShutdownHost_Task', hostRef(hostId), { force: false }),
    async (run) => { await run(`esxcli system shutdown ${action === 'reboot' ? 'reboot' : 'poweroff'} --reason=OlogicOS`); return {}; });
}

// ── Réseau standard ──────────────────────────────────────────────────────────────────────────────
async function networkState(env, hostId) {
  const ns = await manager(env.client, hostId, 'networkSystem');
  const net = (await retrieveOne(env.client, 'HostSystem', hostId, ['config.network']))['config.network'] ?? {};
  const managed = new Set(arr(net.vnic).map((n) => str(n.portgroup)).filter(Boolean));
  return { ns, vswitches: arr(net.vswitch), portgroups: arr(net.portgroup), managed };
}
const carriesManagement = (s, vswitch) => s.portgroups.some((g) => str(g.spec?.vswitchName) === vswitch && s.managed.has(str(g.spec?.name)));
const findSwitch = (s, name) => s.vswitches.find((v) => str(v.name) === name) ?? (() => { throw new VmwError('NOT_FOUND', 404); })();
const findGroup = (s, name) => s.portgroups.find((g) => str(g.spec?.name) === name) ?? (() => { throw new VmwError('NOT_FOUND', 404); })();
const uplinkList = (v) => arr(v ?? []).map(V.nicDevice);
const net = (env, method, ns, args) => async () => { await env.client.call(method, ns, args); return {}; };

export async function addVswitch(env, hostId, { name, mtu = 1500, uplinks }) {
  V.vswitchName(name); V.int(mtu, 1280, 9000);
  const nics = uplinkList(uplinks);
  const { ns } = await networkState(env, hostId);
  const spec = { numPorts: 128, ...(nics.length ? { bridge: { '@xsi:type': 'HostVirtualSwitchBondBridge', nicDevice: nics } } : {}), mtu };
  return write(env, net(env, 'AddVirtualSwitch', ns, { vswitchName: name, spec }), async (run) => {
    await run(`esxcli network vswitch standard add --vswitch-name=${q(name)}`);
    await run(`esxcli network vswitch standard set --vswitch-name=${q(name)} --mtu=${mtu}`);
    for (const n of nics) await run(`esxcli network vswitch standard uplink add --uplink-name=${n} --vswitch-name=${q(name)}`);
    return {};
  });
}

export async function updateVswitch(env, hostId, name, { mtu, uplinks }) {
  V.vswitchName(name);
  if (mtu !== undefined) V.int(mtu, 1280, 9000);
  const nics = uplinks === undefined ? undefined : uplinkList(uplinks);
  const s = await networkState(env, hostId);
  const current = findSwitch(s, name);
  if (carriesManagement(s, name) && nics && !nics.length) throw new VmwError('management_network');
  const spec = { ...current.spec };
  if (mtu !== undefined) spec.mtu = mtu;
  if (nics !== undefined) {
    spec.bridge = nics.length ? { '@xsi:type': 'HostVirtualSwitchBondBridge', nicDevice: nics } : undefined;
    const teaming = spec.policy?.nicTeaming;
    if (teaming) spec.policy = { ...spec.policy, nicTeaming: { ...teaming, nicOrder: { activeNic: nics } } };
  }
  return write(env, net(env, 'UpdateVirtualSwitch', s.ns, { vswitchName: name, spec }), async (run) => {
    if (mtu !== undefined) await run(`esxcli network vswitch standard set --vswitch-name=${q(name)} --mtu=${mtu}`);
    if (nics !== undefined) {
      const old = arr(current.spec?.bridge?.nicDevice).map(str);
      for (const n of nics.filter((x) => !old.includes(x))) await run(`esxcli network vswitch standard uplink add --uplink-name=${n} --vswitch-name=${q(name)}`);
      for (const n of old.filter((x) => !nics.includes(x))) await run(`esxcli network vswitch standard uplink remove --uplink-name=${V.nicDevice(n)} --vswitch-name=${q(name)}`);
    }
    return {};
  });
}

export async function removeVswitch(env, hostId, name) {
  V.vswitchName(name);
  const s = await networkState(env, hostId);
  findSwitch(s, name);
  if (carriesManagement(s, name)) throw new VmwError('management_network');
  return write(env, net(env, 'RemoveVirtualSwitch', s.ns, { vswitchName: name }),
    async (run) => { await run(`esxcli network vswitch standard remove --vswitch-name=${q(name)}`); return {}; });
}

export async function addPortgroup(env, hostId, { name, vswitch, vlan = 0 }) {
  V.netName(name); V.vswitchName(vswitch); V.int(vlan, 0, 4095);
  const s = await networkState(env, hostId);
  findSwitch(s, vswitch);
  return write(env, net(env, 'AddPortGroup', s.ns, { portgrp: { name, vlanId: vlan, vswitchName: vswitch, policy: '' } }), async (run) => {
    await run(`esxcli network vswitch standard portgroup add --portgroup-name=${q(name)} --vswitch-name=${q(vswitch)}`);
    await run(`esxcli network vswitch standard portgroup set --portgroup-name=${q(name)} --vlan-id=${vlan}`);
    return {};
  });
}

export async function updatePortgroup(env, hostId, name, { vlan }) {
  V.netName(name); V.int(vlan, 0, 4095);
  const s = await networkState(env, hostId);
  const g = findGroup(s, name);
  if (s.managed.has(name)) throw new VmwError('management_network');
  return write(env, net(env, 'UpdatePortGroup', s.ns, { pgName: name, portgrp: { ...g.spec, vlanId: vlan } }),
    async (run) => { await run(`esxcli network vswitch standard portgroup set --portgroup-name=${q(name)} --vlan-id=${vlan}`); return {}; });
}

export async function removePortgroup(env, hostId, name) {
  V.netName(name);
  const s = await networkState(env, hostId);
  const g = findGroup(s, name);
  if (s.managed.has(name)) throw new VmwError('management_network');
  const vswitch = str(g.spec.vswitchName);
  return write(env, net(env, 'RemovePortGroup', s.ns, { pgName: name }),
    async (run) => { await run(`esxcli network vswitch standard portgroup remove --portgroup-name=${q(name)} --vswitch-name=${q(vswitch)}`); return {}; });
}

// ── Stockage et ISO ──────────────────────────────────────────────────────────────────────────────
export async function rescan(env, hostId) {
  const ss = await manager(env.client, hostId, 'storageSystem');
  return write(env,
    async () => { await env.client.call('RescanAllHba', ss); await env.client.call('RescanVmfs', ss); return {}; },
    async (run) => { await run('esxcli storage core adapter rescan --all && vmkfstools -V', { timeoutMs: 300_000 }); return {}; });
}

async function datastoreContext(client, dsId) {
  const p = await retrieveOne(client, 'Datastore', V.ref(dsId), ['name', 'browser', 'host']);
  const mount = str(items(p.host)[0]?.key);
  if (!mount) throw new VmwError('NOT_FOUND', 404);
  const chain = await ancestors(client, 'HostSystem', mount);
  const i = chain.findIndex((a) => a.type === 'Datacenter');
  if (i < 0) throw new VmwError('NOT_FOUND', 404);
  const dcPath = chain.slice(i, -1).reverse().map((a) => a.name).join('/'); // sans le dossier racine
  return { name: V.vmName(str(p.name)), browser: moref('HostDatastoreBrowser', str(p.browser)), datacenter: chain[i].ref, dcPath };
}

export async function listIsos({ client }, dsId) {
  const ds = await datastoreContext(client, dsId);
  const { task } = await startTask(client, 'SearchDatastoreSubFolders_Task', ds.browser, { datastorePath: `[${ds.name}]`, searchSpec: { matchPattern: '*.iso' } });
  const result = await waitTask(client, task, { timeoutMs: 60_000 });
  const out = [];
  for (const dir of items(result)) {
    const folder = str(dir.folderPath) ?? '';
    for (const f of arr(dir.file)) out.push(`${folder}${/[\]/]$/.test(folder) ? (folder.endsWith(']') ? ' ' : '') : '/'}${str(f.path)}`);
  }
  return out.sort().slice(0, 500);
}

/** Envoie une ISO en flux dans le dossier « iso » du datastore, sans jamais écraser un fichier. */
export async function uploadIso(env, dsId, fileName, body, { size, signal } = {}) {
  V.isoName(fileName);
  const { client, ctx } = env;
  const ds = await datastoreContext(client, dsId);
  await write(env,
    async () => {
      await client.call('MakeDirectory', moref('FileManager', str(client.content.fileManager)), { name: `[${ds.name}] iso`, datacenter: moref('Datacenter', ds.datacenter), createParentDirectories: true })
        .catch((e) => { if (e.code !== 'name_taken') throw e; });
      return {};
    },
    async (run) => { await run(`mkdir -p ${q(`/vmfs/volumes/${ds.name}/iso`)}`); return {}; });
  const target = {
    url: `${client.origin}/folder/iso/${encodeURIComponent(fileName)}`, query: { dcPath: ds.dcPath, dsName: ds.name },
    insecure: client.insecure, headers: { cookie: client.cookie },
  };
  const send = async (opts) => {
    try { return await ctx.connectors.rest.request({ ...target, ...opts }); } catch (e) { throw new VmwError(e.code ?? 'CONNECT'); }
  };
  if ((await send({ method: 'HEAD' })).ok) throw new VmwError('name_taken');
  if (signal?.aborted) throw new VmwError('TIMEOUT');
  const res = await send({
    method: 'PUT', body, timeoutMs: UPLOAD_MS,
    headers: { ...target.headers, 'content-type': 'application/octet-stream', ...(size ? { 'content-length': String(size) } : {}) },
  });
  if (res.status === 401) throw new VmwError('AUTH', 401);
  if (res.status === 403) throw new VmwError('FORBIDDEN', 403);
  if (!res.ok) throw new VmwError(`http_${res.status}`, res.status);
  return { path: `[${ds.name}] iso/${fileName}` };
}

// ── Services, NTP, démarrage automatique ─────────────────────────────────────────────────────────
export async function serviceAction(env, hostId, serviceId, action) {
  V.serviceKey(serviceId); V.oneOf(action, ['start', 'stop', 'restart', 'on', 'off']);
  if (PROTECTED_SERVICES.has(serviceId) && (action === 'stop' || action === 'off')) throw new VmwError('protected_service');
  const ss = await manager(env.client, hostId, 'serviceSystem');
  const script = INIT_SCRIPTS[serviceId];
  const policy = action === 'on' || action === 'off';
  return write(env,
    async () => {
      if (policy) await env.client.call('UpdateServicePolicy', ss, { id: serviceId, policy: action });
      else await env.client.call({ start: 'StartService', stop: 'StopService', restart: 'RestartService' }[action], ss, { id: serviceId });
      return {};
    },
    script ? async (run) => { await run(policy ? `chkconfig ${script} ${action}` : `/etc/init.d/${script} ${action}`); return {}; } : null);
}

export async function setNtp(env, hostId, servers) {
  const list = arr(servers).map(V.ntpServer);
  if (list.length > 8) throw new VmwError('invalid_input');
  const ds = await manager(env.client, hostId, 'dateTimeSystem');
  return write(env,
    async () => { await env.client.call('UpdateDateTimeConfig', ds, { config: { ntpConfig: { server: list.length ? list : '' } } }); return {}; },
    list.length ? async (run) => { await run(`esxcli system ntp set ${list.map((s) => `-s ${q(s)}`).join(' ')} --enabled=true`); return {}; } : null);
}

/** Active le démarrage automatique global et/ou le règle pour une VM de l'hôte. */
export async function setAutostart(env, hostId, { enabled, vm, start, order = -1, delaySec = -1 }) {
  if (enabled === undefined && !vm) throw new VmwError('invalid_input');
  if (vm) { V.ref(vm); V.int(order, -1, 1000); V.int(delaySec, -1, 3600); }
  const am = await manager(env.client, hostId, 'autoStartManager');
  const spec = {
    ...(enabled !== undefined ? { defaults: { enabled: !!enabled } } : {}),
    ...(vm ? { powerInfo: { key: moref('VirtualMachine', vm), startOrder: order, startDelay: delaySec, waitForHeartbeat: 'systemDefault', startAction: start ? 'powerOn' : 'none', stopDelay: -1, stopAction: 'systemDefault' } } : {}),
  };
  return write(env,
    async () => { await env.client.call('ReconfigureAutostart', am, { spec }); return {}; },
    async (run) => {
      if (enabled !== undefined) await run(`vim-cmd hostsvc/autostartmanager/enable_autostart ${enabled ? 'true' : 'false'}`);
      if (vm) await run(`vim-cmd hostsvc/autostartmanager/update_autostartentry ${/^\d+$/.test(vm) ? vm : q(vm)} ${start ? 'powerOn' : 'none'} ${delaySec} ${order} systemDefault -1 systemDefault`);
      return {};
    });
}
