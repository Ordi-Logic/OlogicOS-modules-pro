// Machines virtuelles d'un hôte Hyper-V : liste, démarrage, arrêt, point de contrôle. Ni suppression ni restauration.
import { invoke, parseFnJson } from '../invoke.js';
import { WinError } from '../validate.js';

export const fn = 'Get-OlogicVMs';
/** Sans le rôle Hyper-V, on ne revérifie que de loin en loin. */
export const everyMs = (cache) => (cache.data?.available === false ? 6 * 60 * 60_000 : 2 * 60_000);
export const timeoutMs = 90_000;
export const events = ['windows.vm.stopped', 'windows.vm.recovered'];
export const severity = 'critical';
export const ACTIONS = ['start', 'shutdown', 'turnoff', 'checkpoint'];
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const text = (v, max = 256) => (v === null || v === undefined ? null : String(v).slice(0, max));
const num = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

export function parse(json) {
  return {
    available: json?.available === true,
    vms: [].concat(json?.items ?? []).filter((v) => v && ID.test(v.Id) && typeof v.Name === 'string').slice(0, 500).map((v) => ({
      id: v.Id, name: text(v.Name), state: text(v.State, 32), cpuPct: num(v.CpuUsage), memoryMb: num(v.MemoryMb), uptimeSec: num(v.UptimeSec), checkpoints: num(v.Checkpoints) ?? 0,
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Une VM surveillée doit tourner : arrêtée, suspendue ou disparue, elle est signalée. */
export function problems(data, { cfg }) {
  const out = new Map();
  if (!data.available) return out;
  for (const name of cfg.monitoredVms) {
    const vm = data.vms.find((v) => v.name.toLowerCase() === name.toLowerCase());
    if (vm?.state !== 'Running') out.set(name, { vm: name, state: vm?.state ?? 'Missing' });
  }
  return out;
}

/** Rôle devenu illisible : les alertes ouvertes restent. */
export const unknown = (data) => !data.available;

export async function act(ctx, cfg, vmId, action) {
  if (!ACTIONS.includes(action)) throw new WinError('invalid_action');
  if (typeof vmId !== 'string' || !ID.test(vmId)) throw new WinError('invalid_input');
  // Un arrêt propre attend le système invité.
  const r = await invoke(ctx, cfg, 'Invoke-OlogicVMAction', { Action: action, VmId: vmId }, 5 * 60_000);
  if (r.errors.length || !r.text.trim()) throw new WinError('VM_ACTION_FAILED');
  return { ok: true, vmId, action, state: text(parseFnJson(r.text)?.state, 32) };
}
