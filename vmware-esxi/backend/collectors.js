// Normalisation pure des propriétés vSphere.
import { arr, str, num, bool, items } from './soap.js';

export const INVENTORY = {
  HostSystem: ['name', 'summary.hardware.numCpuCores', 'summary.hardware.cpuMhz', 'summary.hardware.memorySize', 'summary.hardware.model', 'summary.hardware.cpuModel',
    'summary.quickStats.overallCpuUsage', 'summary.quickStats.overallMemoryUsage', 'summary.quickStats.uptime', 'summary.config.product.fullName',
    'runtime.connectionState', 'runtime.powerState', 'runtime.inMaintenanceMode', 'runtime.healthSystemRuntime.systemHealthInfo'],
  VirtualMachine: ['name', 'config.template', 'runtime.powerState', 'runtime.host', 'runtime.maxCpuUsage', 'summary.config.numCpu', 'summary.config.memorySizeMB',
    'summary.config.guestFullName', 'summary.config.vmPathName', 'summary.quickStats.overallCpuUsage', 'summary.quickStats.guestMemoryUsage',
    'summary.quickStats.uptimeSeconds', 'summary.storage.committed', 'guest.toolsRunningStatus', 'guest.ipAddress'],
  Datastore: ['name', 'summary.type', 'summary.capacity', 'summary.freeSpace', 'summary.accessible', 'host'],
};

const POWER_STATE = { poweredOn: 'running', poweredOff: 'stopped', suspended: 'suspended' };
const pct = (used, total) => (used === null || !total ? null : Math.min(Math.round((used / total) * 1000) / 10, 100));
const MB = 1024 * 1024;

export function normHost({ ref, props: p }) {
  const cores = num(p['summary.hardware.numCpuCores']);
  const mhz = num(p['summary.hardware.cpuMhz']);
  const maxMemB = num(p['summary.hardware.memorySize']);
  const memMb = num(p['summary.quickStats.overallMemoryUsage']);
  const sensors = arr(p['runtime.healthSystemRuntime.systemHealthInfo']?.numericSensorInfo);
  const health = sensors.map((s) => ({ name: str(s.name), state: str(s.healthState?.key) }))
    .filter((s) => s.state === 'red' || s.state === 'yellow').slice(0, 20);
  const memB = memMb === null ? null : memMb * MB;
  return {
    id: ref, name: str(p.name) ?? ref, model: str(p['summary.hardware.model']), cpuModel: str(p['summary.hardware.cpuModel']),
    version: str(p['summary.config.product.fullName']), connection: str(p['runtime.connectionState']) ?? 'unknown',
    power: str(p['runtime.powerState']), maintenance: bool(p['runtime.inMaintenanceMode']),
    cpuCores: cores, cpuPct: pct(num(p['summary.quickStats.overallCpuUsage']), cores && mhz ? cores * mhz : 0),
    memB, maxMemB, memPct: pct(memB, maxMemB), uptimeSec: num(p['summary.quickStats.uptime']),
    sensorCount: sensors.length, health,
  };
}

export function normVm({ ref, props: p }) {
  const memMb = num(p['summary.config.memorySizeMB']);
  const status = POWER_STATE[str(p['runtime.powerState'])] ?? 'unknown';
  const on = status === 'running';
  return {
    id: ref, name: str(p.name) ?? ref, host: str(p['runtime.host']), status, template: bool(p['config.template']),
    cpus: num(p['summary.config.numCpu']), memMb, guestOs: str(p['summary.config.guestFullName']), path: str(p['summary.config.vmPathName']),
    cpuPct: on ? pct(num(p['summary.quickStats.overallCpuUsage']), num(p['runtime.maxCpuUsage'])) : null,
    memPct: on ? pct(num(p['summary.quickStats.guestMemoryUsage']), memMb) : null,
    uptimeSec: on ? num(p['summary.quickStats.uptimeSeconds']) : null, storageB: num(p['summary.storage.committed']),
    ip: str(p['guest.ipAddress']), tools: str(p['guest.toolsRunningStatus']) === 'guestToolsRunning',
  };
}

export function normDatastore({ ref, props: p }) {
  const totalB = num(p['summary.capacity']);
  const freeB = num(p['summary.freeSpace']);
  const usedB = totalB === null || freeB === null ? null : totalB - freeB;
  return {
    id: ref, name: str(p.name) ?? ref, type: str(p['summary.type']), accessible: bool(p['summary.accessible']),
    totalB, freeB, usedB, pct: pct(usedB, totalB), hosts: items(p.host).map((m) => str(m.key)).filter(Boolean),
  };
}

export function normTask({ ref, props: { info } }) {
  return {
    id: ref, op: str(info?.descriptionId) ?? str(info?.name), entity: str(info?.entity), entityName: str(info?.entityName),
    user: str(info?.reason?.userName), state: str(info?.state), progress: num(info?.progress),
    error: str(info?.state) === 'error' ? (info?.error?.fault?.['@xsi:type'] ?? 'fault') : null,
    startedAt: str(info?.startTime) ?? str(info?.queueTime), endedAt: str(info?.completeTime),
  };
}
