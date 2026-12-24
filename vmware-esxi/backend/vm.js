// Opérations sur une VM : lecture du matériel, alimentation, snapshots, modification, suppression.
import { retrieveOne } from './inventory.js';
import { VmwError, arr, items, str, num, bool, xsiType, moref } from './soap.js';
import { write, startTask, q } from './env.js';
import * as V from './validate.js';
import { noteAction } from './state.js';

const GIB_KB = 1048576;
const self = (id) => moref('VirtualMachine', V.ref(id));
/** Sur un ESXi autonome, l'identifiant de la VM est le « vmid » de vim-cmd. */
const vmid = (id) => (/^\d+$/.test(id) ? id : (() => { throw new VmwError('unsupported'); })());

async function readRaw(client, id) {
  return retrieveOne(client, 'VirtualMachine', V.ref(id), ['name', 'config.annotation', 'config.firmware', 'config.hardware.device', 'config.hardware.numCoresPerSocket',
    'runtime.powerState', 'runtime.host', 'summary.config.numCpu', 'summary.config.memorySizeMB', 'summary.config.vmPathName', 'snapshot']);
}

const devicesOf = (props) => items(props['config.hardware.device']);
const isDisk = (d) => xsiType(d) === 'VirtualDisk';
const isNic = (d) => d.macAddress !== undefined;
const isCdrom = (d) => xsiType(d) === 'VirtualCdrom';

function flattenSnapshots(list, depth = 0, out = []) {
  for (const s of arr(list)) {
    out.push({ id: str(s.snapshot), name: str(s.name), description: str(s.description) ?? '', createdAt: str(s.createTime), depth });
    flattenSnapshots(s.childSnapshotList, depth + 1, out);
  }
  return out;
}

export function describeVm(id, p) {
  const devices = devicesOf(p);
  return {
    id, name: str(p.name), power: str(p['runtime.powerState']), host: str(p['runtime.host']), firmware: str(p['config.firmware']),
    notes: str(p['config.annotation']) ?? '', cpus: num(p['summary.config.numCpu']), coresPerSocket: num(p['config.hardware.numCoresPerSocket']),
    memoryMiB: num(p['summary.config.memorySizeMB']), path: str(p['summary.config.vmPathName']),
    disks: devices.filter(isDisk).map((d) => ({ key: num(d.key), label: str(d.deviceInfo?.label), sizeGiB: Math.round((num(d.capacityInKB) / GIB_KB) * 100) / 100, file: str(d.backing?.fileName), thin: bool(d.backing?.thinProvisioned) })),
    nics: devices.filter(isNic).map((d) => ({ key: num(d.key), label: str(d.deviceInfo?.label), adapter: (xsiType(d) ?? '').replace('Virtual', '').toLowerCase(), mac: str(d.macAddress), network: str(d.backing?.deviceName), connected: bool(d.connectable?.startConnected) })),
    cdroms: devices.filter(isCdrom).map((d) => ({ key: num(d.key), label: str(d.deviceInfo?.label), iso: str(d.backing?.fileName) })),
    snapshots: flattenSnapshots(p.snapshot?.rootSnapshotList),
  };
}

export const getVm = async ({ client }, id) => describeVm(V.ref(id), await readRaw(client, id));

// ── Alimentation ─────────────────────────────────────────────────────────────────────────────────
const POWER_API = { start: ['PowerOnVM_Task', true], stop: ['PowerOffVM_Task', true], suspend: ['SuspendVM_Task', true], reset: ['ResetVM_Task', true], shutdown: ['ShutdownGuest', false], reboot: ['RebootGuest', false] };
const POWER_SSH = { start: 'power.on', stop: 'power.off', suspend: 'power.suspend', reset: 'power.reset', shutdown: 'power.shutdown', reboot: 'power.reboot' };

export async function power(env, id, action) {
  V.oneOf(action, V.POWER);
  const target = self(id);
  noteAction(env.instance.id, id);
  const [method, isTask] = POWER_API[action];
  return write(env,
    async () => (isTask ? startTask(env.client, method, target) : (await env.client.call(method, target), {})),
    async (run) => { await run(`vim-cmd vmsvc/${POWER_SSH[action]} ${vmid(id)}`); return {}; });
}

// ── Snapshots ────────────────────────────────────────────────────────────────────────────────────
export async function createSnapshot(env, id, { name, description, memory = false, quiesce = false }) {
  V.snapName(name);
  const desc = V.text(description, 500);
  return write(env,
    () => startTask(env.client, 'CreateSnapshot_Task', self(id), { name, description: desc, memory: !!memory, quiesce: !!quiesce }),
    async (run) => { await run(`vim-cmd vmsvc/snapshot.create ${vmid(id)} ${q(name)} ${q(desc)} ${memory ? 1 : 0} ${quiesce ? 1 : 0}`, { timeoutMs: 300_000 }); return {}; });
}

/** Un snapshot n'est manipulé que s'il appartient bien à la VM visée. */
async function ownSnapshot(env, id, snapshot) {
  const vm = await getVm(env, id);
  if (!vm.snapshots.some((s) => s.id === snapshot)) throw new VmwError('NOT_FOUND', 404);
  return { ref: moref('VirtualMachineSnapshot', snapshot), number: /-snapshot-(\d+)$/.exec(snapshot)?.[1] ?? (/^\d+$/.test(snapshot) ? snapshot : null) };
}
const snapNumber = (s) => s.number ?? (() => { throw new VmwError('unsupported'); })();

export async function revertSnapshot(env, id, snapshot) {
  const s = await ownSnapshot(env, id, V.ref(snapshot));
  noteAction(env.instance.id, id);
  return write(env,
    () => startTask(env.client, 'RevertToSnapshot_Task', s.ref),
    async (run) => { await run(`vim-cmd vmsvc/snapshot.revert ${vmid(id)} ${snapNumber(s)} 0`, { timeoutMs: 300_000 }); return {}; });
}

export async function removeSnapshot(env, id, snapshot, { children = false } = {}) {
  const s = await ownSnapshot(env, id, V.ref(snapshot));
  return write(env,
    () => startTask(env.client, 'RemoveSnapshot_Task', s.ref, { removeChildren: !!children }),
    async (run) => { await run(`vim-cmd vmsvc/snapshot.remove ${vmid(id)} ${snapNumber(s)}${children ? ' 1' : ''}`, { timeoutMs: 300_000 }); return {}; });
}

// ── Modification ─────────────────────────────────────────────────────────────────────────────────
const reconfigure = (env, id, spec) => startTask(env.client, 'ReconfigVM_Task', self(id), { spec });

/** « [ds] dossier/x.vmx » → « /vmfs/volumes/ds/dossier/x.vmx ». */
export function fsPath(dsPath, ext) {
  const { datastore, path } = V.datastorePath(dsPath, ext);
  return `/vmfs/volumes/${datastore}/${path}`;
}

const vmxEncode = (v) => String(v).replace(/[|"\r\n\x00-\x1f]/g, (c) => `|${c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()}`);
export const vmxLine = (k, v) => `${k} = "${vmxEncode(v)}"`;

/** Applique des clés à un .vmx (`null` supprime ; `prefix.*` supprime un bloc). */
export function editVmx(source, changes) {
  const dropped = Object.entries(changes).filter(([, v]) => v === null).map(([k]) => k.toLowerCase());
  const touched = new Set(Object.keys(changes).map((k) => k.toLowerCase()));
  const kept = source.split('\n').filter((line) => {
    const key = line.split('=')[0].trim().toLowerCase();
    return key && !touched.has(key) && !dropped.some((d) => d.endsWith('.*') && key.startsWith(d.slice(0, -1)));
  });
  const added = Object.entries(changes).filter(([k, v]) => v !== null && !k.endsWith('.*')).map(([k, v]) => vmxLine(k, v));
  return `${[...kept, ...added].join('\n')}\n`;
}

/** Modification par SSH : VM éteinte, .vmx réécrit puis relu par l'hôte. */
async function patchVmx(run, id, props, changes, before) {
  if (str(props['runtime.powerState']) !== 'poweredOff') throw new VmwError('vm_running');
  const file = fsPath(str(props['summary.config.vmPathName']), 'vmx');
  const source = await run(`cat ${q(file)}`);
  if (before) await before(file.slice(0, file.lastIndexOf('/')));
  await run(`cat > ${q(`${file}.new`)} && mv ${q(`${file}.new`)} ${q(file)}`, { stdin: editVmx(source, changes) });
  await run(`vim-cmd vmsvc/reload ${vmid(id)}`);
  return {};
}

/** Emplacement d'un périphérique (« scsi0:1 ») d'après son contrôleur. */
function slotOf(devices, device) {
  const ctrl = devices.find((d) => num(d.key) === num(device.controllerKey));
  const type = xsiType(ctrl) ?? '';
  const bus = /SCSI|LsiLogic|BusLogic/.test(type) ? 'scsi' : /AHCI|SATA/.test(type) ? 'sata' : /NVME/i.test(type) ? 'nvme' : /IDE/.test(type) ? 'ide' : null;
  if (!bus) throw new VmwError('unsupported');
  return `${bus}${num(ctrl.busNumber)}:${num(device.unitNumber)}`;
}

const findDevice = (devices, key, test) => devices.find((d) => num(d.key) === key && test(d)) ?? (() => { throw new VmwError('NOT_FOUND', 404); })();

export async function updateVm(env, id, { cpus, coresPerSocket, memoryMiB, notes }) {
  const spec = {}; const vmx = {};
  if (notes !== undefined) { spec.annotation = V.text(notes, 4000); vmx.annotation = notes; }
  if (cpus !== undefined) { spec.numCPUs = V.int(cpus, 1, 768); vmx.numvcpus = cpus; }
  if (coresPerSocket !== undefined) { spec.numCoresPerSocket = V.int(coresPerSocket, 1, 128); vmx['cpuid.coresPerSocket'] = coresPerSocket; }
  if (memoryMiB !== undefined) { spec.memoryMB = V.int(memoryMiB, 4, 24 * 1024 * 1024); if (memoryMiB % 4) throw new VmwError('invalid_input'); vmx.memSize = memoryMiB; }
  if (!Object.keys(spec).length) throw new VmwError('invalid_input');
  const props = await readRaw(env.client, id);
  return write(env, () => reconfigure(env, id, spec), (run) => patchVmx(run, id, props, vmx));
}

// ── Disques ──────────────────────────────────────────────────────────────────────────────────────
function freeScsiSlot(devices) {
  const ctrl = devices.find((d) => /SCSIController|LsiLogic|BusLogic/.test(xsiType(d) ?? ''));
  if (!ctrl) throw new VmwError('no_free_slot');
  const used = new Set(devices.filter((d) => num(d.controllerKey) === num(ctrl.key)).map((d) => num(d.unitNumber)));
  const unit = Array.from({ length: 16 }, (_, i) => i).find((u) => u !== 7 && !used.has(u));
  if (unit === undefined) throw new VmwError('no_free_slot');
  return { ctrl, unit, bus: num(ctrl.busNumber) };
}
const vmdkFlag = { thin: 'thin', thick: 'zeroedthick', eagerThick: 'eagerzeroedthick' };
export const vmkfsCreate = (sizeGiB, mode, file) => `vmkfstools -c ${sizeGiB}G -d ${vmdkFlag[mode]} ${q(file)}`;
export const diskBacking = (fileName, mode) => ({
  '@xsi:type': 'VirtualDiskFlatVer2BackingInfo', fileName, diskMode: 'persistent', thinProvisioned: mode === 'thin',
  ...(mode === 'eagerThick' ? { eagerlyScrub: true } : {}),
});

export async function addDisk(env, id, { sizeGiB, diskMode = 'thin' }) {
  V.int(sizeGiB, 1, 62 * 1024); V.oneOf(diskMode, V.DISK_MODES);
  const props = await readRaw(env.client, id);
  const { ctrl, unit, bus } = freeScsiSlot(devicesOf(props));
  const { datastore, path } = V.datastorePath(str(props['summary.config.vmPathName']), 'vmx');
  const change = {
    operation: 'add', fileOperation: 'create',
    device: { '@xsi:type': 'VirtualDisk', key: -1, backing: diskBacking(`[${datastore}]`, diskMode), controllerKey: num(ctrl.key), unitNumber: unit, capacityInKB: sizeGiB * GIB_KB },
  };
  return write(env, () => reconfigure(env, id, { deviceChange: change }), (run) => {
    const name = `${path.slice(path.lastIndexOf('/') + 1, -4)}-${bus}-${unit}-${Date.now().toString(36)}.vmdk`;
    const slot = `scsi${bus}:${unit}`;
    return patchVmx(run, id, props, { [`${slot}.present`]: 'TRUE', [`${slot}.deviceType`]: 'scsi-hardDisk', [`${slot}.fileName`]: name },
      (dir) => run(vmkfsCreate(sizeGiB, diskMode, `${dir}/${name}`), { timeoutMs: 900_000 }));
  });
}

export async function growDisk(env, id, key, { sizeGiB }) {
  V.int(sizeGiB, 1, 62 * 1024);
  const props = await readRaw(env.client, id);
  const disk = findDevice(devicesOf(props), key, isDisk);
  if (sizeGiB * GIB_KB <= num(disk.capacityInKB)) throw new VmwError('disk_shrink');
  const device = { '@xsi:type': 'VirtualDisk', key, backing: disk.backing, controllerKey: str(disk.controllerKey), unitNumber: str(disk.unitNumber), capacityInKB: sizeGiB * GIB_KB };
  return write(env, () => reconfigure(env, id, { deviceChange: { operation: 'edit', device } }), async (run) => {
    if (str(props['runtime.powerState']) !== 'poweredOff') throw new VmwError('vm_running');
    await run(`vmkfstools -X ${sizeGiB}G ${q(fsPath(str(disk.backing.fileName), 'vmdk'))}`, { timeoutMs: 900_000 });
    await run(`vim-cmd vmsvc/reload ${vmid(id)}`);
    return {};
  });
}

export async function removeDisk(env, id, key, { destroy = false } = {}) {
  const props = await readRaw(env.client, id);
  const devices = devicesOf(props);
  const disk = findDevice(devices, key, isDisk);
  const change = { operation: 'remove', ...(destroy ? { fileOperation: 'destroy' } : {}), device: { '@xsi:type': 'VirtualDisk', key, controllerKey: str(disk.controllerKey), unitNumber: str(disk.unitNumber), capacityInKB: str(disk.capacityInKB) } };
  return write(env, () => reconfigure(env, id, { deviceChange: change }), (run) => patchVmx(run, id, props, { [`${slotOf(devices, disk)}.*`]: null })
    .then(async (r) => { if (destroy) await run(`vmkfstools -U ${q(fsPath(str(disk.backing.fileName), 'vmdk'))}`); return r; }));
}

// ── Cartes réseau et lecteur CD ──────────────────────────────────────────────────────────────────
export const nicBacking = (network) => ({ '@xsi:type': 'VirtualEthernetCardNetworkBackingInfo', deviceName: network });
export const connectable = (on) => ({ startConnected: on, allowGuestControl: true, connected: on });

export async function addNic(env, id, { network, adapter = 'vmxnet3' }) {
  V.netName(network); V.oneOf(adapter, Object.keys(V.ADAPTERS));
  const props = await readRaw(env.client, id);
  const change = { operation: 'add', device: { '@xsi:type': V.ADAPTERS[adapter], key: -1, backing: nicBacking(network), connectable: connectable(true), addressType: 'generated' } };
  return write(env, () => reconfigure(env, id, { deviceChange: change }), (run) => {
    const used = new Set(devicesOf(props).filter(isNic).map((d) => num(d.key) - 4000));
    const n = `ethernet${Array.from({ length: 10 }, (_, i) => i).find((i) => !used.has(i))}`;
    return patchVmx(run, id, props, { [`${n}.present`]: 'TRUE', [`${n}.virtualDev`]: adapter, [`${n}.networkName`]: network, [`${n}.addressType`]: 'generated' });
  });
}

export async function updateNic(env, id, key, { network, connected }) {
  if (network !== undefined) V.netName(network);
  if (network === undefined && connected === undefined) throw new VmwError('invalid_input');
  const props = await readRaw(env.client, id);
  const nic = findDevice(devicesOf(props), key, isNic);
  const device = {
    ...nic,
    ...(network !== undefined ? { backing: nicBacking(network) } : {}),
    ...(connected !== undefined ? { connectable: connectable(!!connected) } : {}),
  };
  const n = `ethernet${key - 4000}`;
  return write(env, () => reconfigure(env, id, { deviceChange: { operation: 'edit', device } }), (run) => patchVmx(run, id, props, {
    ...(network !== undefined ? { [`${n}.networkName`]: network } : {}),
    ...(connected !== undefined ? { [`${n}.startConnected`]: connected ? 'TRUE' : 'FALSE' } : {}),
  }));
}

export async function removeNic(env, id, key) {
  const props = await readRaw(env.client, id);
  const nic = findDevice(devicesOf(props), key, isNic);
  return write(env, () => reconfigure(env, id, { deviceChange: { operation: 'remove', device: nic } }),
    (run) => patchVmx(run, id, props, { [`ethernet${key - 4000}.*`]: null }));
}

export const cdromBacking = (iso) => (iso
  ? { '@xsi:type': 'VirtualCdromIsoBackingInfo', fileName: iso }
  : { '@xsi:type': 'VirtualCdromRemotePassthroughBackingInfo', deviceName: '', exclusive: false });

export async function setCdrom(env, id, { iso = null }) {
  if (iso) V.datastorePath(iso, 'iso');
  const props = await readRaw(env.client, id);
  const devices = devicesOf(props);
  const cd = devices.find(isCdrom);
  if (!cd) throw new VmwError('NOT_FOUND', 404);
  const device = { '@xsi:type': 'VirtualCdrom', key: str(cd.key), backing: cdromBacking(iso), connectable: connectable(!!iso), controllerKey: str(cd.controllerKey), unitNumber: str(cd.unitNumber) };
  return write(env, () => reconfigure(env, id, { deviceChange: { operation: 'edit', device } }), (run) => {
    const slot = slotOf(devices, cd);
    return patchVmx(run, id, props, iso
      ? { [`${slot}.present`]: 'TRUE', [`${slot}.deviceType`]: 'cdrom-image', [`${slot}.fileName`]: fsPath(iso, 'iso'), [`${slot}.startConnected`]: 'TRUE' }
      : { [`${slot}.startConnected`]: 'FALSE' });
  });
}

// ── Suppression ──────────────────────────────────────────────────────────────────────────────────
export async function deleteVm(env, id, confirmName) {
  const vm = await getVm(env, id);
  if (confirmName !== vm.name) throw new VmwError('name_mismatch');
  if (vm.power !== 'poweredOff') throw new VmwError('vm_running');
  noteAction(env.instance.id, id);
  return write(env,
    () => startTask(env.client, 'Destroy_Task', self(id)),
    async (run) => { await run(`vim-cmd vmsvc/destroy ${vmid(id)}`, { timeoutMs: 300_000 }); return {}; });
}
