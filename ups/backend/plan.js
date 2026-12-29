// Plan d'arrêt d'un onduleur : validation et correspondance « cible → appel d'outil MCP ». Fonctions pures.
import { randomUUID } from 'node:crypto';

const bad = (detail) => Object.assign(new Error('invalid_input'), { code: 'invalid_input', detail });

/** Modules que le plan a le droit d'appeler. */
export const PLAN_MODULES = ['linux-host-monitor', 'windows', 'truenas', 'proxmox-ve', 'network-scanner'];

/** Types de cible : module, champs exigés, appels d'arrêt (et de rallumage pour les invités). */
export const KINDS = {
  linux: { module: 'linux-host-monitor', fields: ['confirmName'], off: (t) => ['linux_host_monitor_poweroff_host', { instanceId: t.instanceId, confirmHostname: t.confirmName }] },
  windows: { module: 'windows', fields: [], off: (t) => ['windows_shutdown_host', { instanceId: t.instanceId }] },
  truenas: { module: 'truenas', fields: [], off: (t) => ['truenas_shutdown_system', { instanceId: t.instanceId }] },
  'proxmox-node': { module: 'proxmox-ve', fields: ['node'], off: (t) => ['proxmox_ve_node_power', { instanceId: t.instanceId, node: t.node, action: 'shutdown' }] },
  'proxmox-guest': {
    module: 'proxmox-ve', fields: ['node', 'guestType', 'vmid'],
    off: (t) => ['proxmox_ve_guest_power', { instanceId: t.instanceId, node: t.node, type: t.guestType, vmid: t.vmid, action: 'shutdown' }],
    on: (t) => ['proxmox_ve_guest_power', { instanceId: t.instanceId, node: t.node, type: t.guestType, vmid: t.vmid, action: 'start' }],
  },
};

export const DEFAULT_PLAN = {
  armed: false, armedBy: null,
  triggers: { onBatterySec: 300, runtimeBelowSec: 600, chargeBelow: 30, lowBattery: true },
  wake: { enabled: true, minCharge: 30, stableSec: 300 },
  steps: [],
};

const int = (v, min, max, { optional = false } = {}) => {
  if (optional && (v === null || v === undefined || v === '')) return null;
  if (!Number.isInteger(v) || v < min || v > max) throw bad('number');
  return v;
};
const str = (v, max = 128) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw bad('string'); return v; };
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

function target(t) {
  const kind = KINDS[t?.kind];
  if (!kind) throw bad('kind');
  const out = { id: typeof t.id === 'string' && t.id.length <= 64 && t.id ? t.id : randomUUID(), kind: t.kind, instanceId: str(t.instanceId, 64), label: str(t.label, 80) };
  if (kind.fields.includes('confirmName')) out.confirmName = str(t.confirmName, 255);
  if (kind.fields.includes('node')) out.node = str(t.node, 63);
  if (kind.fields.includes('guestType')) { if (!['qemu', 'lxc'].includes(t.guestType)) throw bad('guestType'); out.guestType = t.guestType; }
  if (kind.fields.includes('vmid')) out.vmid = int(t.vmid, 100, 999_999_999);
  // `ip` : vérifie que la machine est éteinte ou revenue ; `scannerInstanceId` : réveil par la découverte réseau.
  if (t.ip) { if (!IPV4.test(t.ip)) throw bad('ip'); out.ip = t.ip; }
  if (t.scannerInstanceId) { if (!out.ip) throw bad('ip'); out.scannerInstanceId = str(t.scannerInstanceId, 64); }
  return out;
}

/** Entrée de l'interface → plan enregistré (toujours DÉSARMÉ : une modification doit être réarmée). */
export function validatePlan(input) {
  const tr = input?.triggers ?? {};
  const wake = input?.wake ?? {};
  if (!Array.isArray(input?.steps) || input.steps.length > 20) throw bad('steps');
  const triggers = {
    onBatterySec: int(tr.onBatterySec, 0, 86_400, { optional: true }),
    runtimeBelowSec: int(tr.runtimeBelowSec, 30, 86_400, { optional: true }),
    chargeBelow: int(tr.chargeBelow, 1, 99, { optional: true }),
    lowBattery: tr.lowBattery !== false,
  };
  if (triggers.onBatterySec === null && triggers.runtimeBelowSec === null && triggers.chargeBelow === null && !triggers.lowBattery) throw bad('triggers');
  const steps = input.steps.map((s) => {
    if (!Array.isArray(s?.targets) || !s.targets.length || s.targets.length > 20) throw bad('targets');
    return { id: typeof s.id === 'string' && s.id && s.id.length <= 64 ? s.id : randomUUID(), timeoutSec: int(s.timeoutSec, 30, 3600), targets: s.targets.map(target) };
  });
  const ids = steps.flatMap((s) => s.targets.map((t) => t.id));
  if (new Set(ids).size !== ids.length) throw bad('duplicate');
  return {
    armed: false, armedBy: null, triggers,
    wake: { enabled: wake.enabled !== false, minCharge: int(wake.minCharge ?? 30, 0, 100), stableSec: int(wake.stableSec ?? 300, 0, 3600) },
    steps,
  };
}

/** Droits avec lesquels le plan s'exécute : ceux de l'administrateur qui l'a armé, bornés aux modules du plan. */
export const principalFor = (user) => ({ actor: 'ups', userId: user.userId, role: 'admin', modules: PLAN_MODULES });

/** Vérifie à blanc chaque appel du plan (droits, instance, schéma, outil présent) → [{ targetId, label, reason }]. */
export async function checkPlan(ctx, plan, principal) {
  const problems = [];
  for (const step of plan.steps) {
    for (const t of step.targets) {
      const calls = [KINDS[t.kind].off(t)];
      if (plan.wake.enabled && KINDS[t.kind].on) calls.push(KINDS[t.kind].on(t));
      else if (plan.wake.enabled && t.scannerInstanceId) calls.push(['network_scanner_wake_host', { instanceId: t.scannerInstanceId, ip: t.ip }]);
      for (const [name, args] of calls) {
        const r = await ctx.mcp.precheck(name, args, principal);
        if (!r?.ok) { problems.push({ targetId: t.id, label: t.label, reason: String(r?.message ?? 'unavailable').slice(0, 200) }); break; }
      }
    }
  }
  return problems;
}
