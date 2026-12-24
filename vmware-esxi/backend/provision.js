// Création d'une VM : API (Folder.CreateVM_Task) ou, en licence gratuite, .vmx + vmkfstools + registervm.
import { retrieve, retrieveOne, ancestors, waitTask } from './inventory.js';
import { VmwError, items, str, num, moref } from './soap.js';
import { write, startTask, q } from './env.js';
import * as V from './validate.js';
import { connectable, nicBacking, cdromBacking, diskBacking, vmkfsCreate, vmxLine, fsPath, power } from './vm.js';

async function hostContext(client, hostId) {
  const chain = await ancestors(client, 'HostSystem', V.ref(hostId));
  const dc = chain.find((a) => a.type === 'Datacenter');
  const compute = chain[1];
  if (!dc || !compute) throw new VmwError('NOT_FOUND', 404);
  const host = await retrieveOne(client, 'HostSystem', hostId, ['datastore', 'network']);
  const pool = str((await retrieveOne(client, compute.type, compute.ref, ['resourcePool'])).resourcePool);
  const datastores = await retrieve(client, 'Datastore', items(host.datastore).map(str), ['name', 'summary.freeSpace', 'summary.capacity', 'summary.accessible']);
  // Les groupes de ports distribués ne sont pas pris en charge : réseaux standard uniquement.
  const networks = await retrieve(client, 'Network', items(host.network).filter((n) => n['@type'] === 'Network').map(str), ['name']);
  return {
    vmFolder: str(dc.props.vmFolder), pool,
    datastores: datastores.map((d) => ({ id: d.ref, name: str(d.props.name), freeB: num(d.props['summary.freeSpace']), totalB: num(d.props['summary.capacity']), accessible: str(d.props['summary.accessible']) === 'true' })),
    networks: networks.map((n) => str(n.props.name)).sort(),
  };
}

export async function createOptions({ client }, hostId) {
  const { datastores, networks } = await hostContext(client, hostId);
  return { datastores: datastores.filter((d) => d.accessible), networks, guestIds: V.GUEST_IDS, adapters: Object.keys(V.ADAPTERS), diskModes: V.DISK_MODES };
}

export function checkSpec(b) {
  return {
    name: V.vmName(b.name), host: V.ref(b.host), datastore: V.ref(b.datastore),
    guestId: V.oneOf(b.guestId ?? 'otherGuest64', V.GUEST_IDS),
    firmware: V.oneOf(b.firmware ?? 'bios', ['bios', 'efi']),
    cpus: V.int(b.cpus ?? 2, 1, 768), coresPerSocket: V.int(b.coresPerSocket ?? 1, 1, 128),
    memoryMiB: V.int(b.memoryMiB ?? 2048, 4, 24 * 1024 * 1024),
    diskGiB: V.int(b.diskGiB ?? 20, 1, 62 * 1024), diskMode: V.oneOf(b.diskMode ?? 'thin', V.DISK_MODES),
    network: b.network ? V.netName(b.network) : null, adapter: V.oneOf(b.adapter ?? 'vmxnet3', Object.keys(V.ADAPTERS)),
    scsi: V.oneOf(b.scsi ?? 'lsisas', Object.keys(V.SCSI)),
    iso: b.iso ? (V.datastorePath(b.iso, 'iso'), b.iso) : null,
    notes: V.text(b.notes, 4000), start: !!b.start,
  };
}

export function configSpec(s, datastore) {
  const add = (device, extra = {}) => ({ operation: 'add', ...extra, device });
  const devices = [
    add({ '@xsi:type': V.SCSI[s.scsi], key: 1000, busNumber: 0, sharedBus: 'noSharing' }),
    add({ '@xsi:type': 'VirtualDisk', key: -1, backing: diskBacking(`[${datastore}]`, s.diskMode), controllerKey: 1000, unitNumber: 0, capacityInKB: s.diskGiB * 1048576 }, { fileOperation: 'create' }),
    ...(s.network ? [add({ '@xsi:type': V.ADAPTERS[s.adapter], key: -2, backing: nicBacking(s.network), connectable: connectable(true), addressType: 'generated' })] : []),
    add({ '@xsi:type': 'VirtualCdrom', key: -3, backing: cdromBacking(s.iso), connectable: connectable(!!s.iso), controllerKey: 200, unitNumber: 0 }),
  ];
  return {
    name: s.name, guestId: s.guestId, ...(s.notes ? { annotation: s.notes } : {}), files: { vmPathName: `[${datastore}]` },
    numCPUs: s.cpus, numCoresPerSocket: s.coresPerSocket, memoryMB: s.memoryMiB, deviceChange: devices, firmware: s.firmware,
  };
}

const SCSI_VMX = { pvscsi: 'pvscsi', lsisas: 'lsisas1068', lsi: 'lsilogic' };

export function vmxFile(s) {
  const lines = [
    ['.encoding', 'UTF-8'], ['config.version', '8'], ['virtualHW.version', '13'], ['displayName', s.name], ['guestOS', V.GUEST_OS[s.guestId]],
    ['firmware', s.firmware], ['numvcpus', s.cpus], ['cpuid.coresPerSocket', s.coresPerSocket], ['memSize', s.memoryMiB],
    ['pciBridge0.present', 'TRUE'], ['pciBridge4.present', 'TRUE'], ['pciBridge4.virtualDev', 'pcieRootPort'], ['pciBridge4.functions', '8'],
    ['scsi0.present', 'TRUE'], ['scsi0.virtualDev', SCSI_VMX[s.scsi]],
    ['scsi0:0.present', 'TRUE'], ['scsi0:0.deviceType', 'scsi-hardDisk'], ['scsi0:0.fileName', `${s.name}.vmdk`],
    ['ide0:0.present', 'TRUE'],
    ...(s.iso ? [['ide0:0.deviceType', 'cdrom-image'], ['ide0:0.fileName', fsPath(s.iso, 'iso')], ['ide0:0.startConnected', 'TRUE']]
      : [['ide0:0.deviceType', 'atapi-cdrom'], ['ide0:0.startConnected', 'FALSE']]),
    ...(s.network ? [['ethernet0.present', 'TRUE'], ['ethernet0.virtualDev', s.adapter], ['ethernet0.networkName', s.network], ['ethernet0.addressType', 'generated']] : []),
    ...(s.notes ? [['annotation', s.notes]] : []),
  ];
  return `${lines.map(([k, v]) => vmxLine(k, v)).join('\n')}\n`;
}

async function createBySsh(run, spec, datastore) {
  const dir = `/vmfs/volumes/${datastore}/${spec.name}`;
  await run(`test ! -e ${q(dir)} && mkdir ${q(dir)}`);
  try {
    await run(vmkfsCreate(spec.diskGiB, spec.diskMode, `${dir}/${spec.name}.vmdk`), { timeoutMs: 900_000 });
    await run(`cat > ${q(`${dir}/${spec.name}.vmx`)}`, { stdin: vmxFile(spec) });
    const id = (await run(`vim-cmd solo/registervm ${q(`${dir}/${spec.name}.vmx`)}`)).trim();
    if (!/^\d+$/.test(id)) throw new VmwError('command_failed');
    if (spec.start) await run(`vim-cmd vmsvc/power.on ${id}`);
    return { vm: id };
  } catch (e) {
    await run(`rm -rf ${q(dir)}`).catch(() => undefined); // le dossier vient d'être créé par nous
    throw e;
  }
}

export async function createVm(env, body) {
  const spec = checkSpec(body);
  const { client } = env;
  const where = await hostContext(client, spec.host);
  const datastore = where.datastores.find((d) => d.id === spec.datastore && d.accessible);
  if (!datastore) throw new VmwError('NOT_FOUND', 404);
  if (spec.network && !where.networks.includes(spec.network)) throw new VmwError('NOT_FOUND', 404);
  V.vmName(datastore.name);
  return write(env, async () => {
    const r = await startTask(client, 'CreateVM_Task', moref('Folder', where.vmFolder), {
      config: configSpec(spec, datastore.name), pool: moref('ResourcePool', where.pool), host: moref('HostSystem', spec.host),
    });
    if (!spec.start) return r;
    const vm = str(await waitTask(client, r.task, { timeoutMs: 120_000 }));
    return { vm, ...(await power(env, vm, 'start')) };
  }, (run) => createBySsh(run, spec, datastore.name));
}
