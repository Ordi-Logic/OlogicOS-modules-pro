// Séquence d'arrêt puis de rallumage, avancée d'un pas à chaque relevé (aucune promesse longue : l'état est en base,
// un redémarrage d'OlogicOS reprend où il en était). Aucun import d'un autre module : outils MCP seulement.
//
// Phases : shutting → waiting (courant absent) → waking → done.
import { randomUUID } from 'node:crypto';
import { KINDS, principalFor } from './plan.js';
import * as S from './store.js';

const RETRY_MS = 60_000;
export const ACTIVE = ['shutting', 'waiting', 'waking'];
export const isActive = (run) => !!run && ACTIVE.includes(run.phase);

export function createOrchestrator(ctx, { now = () => Date.now() } = {}) {
  const emit = (type, payload, instanceId, severity = 'warning') => ctx.events.emit(`ups.${type}`, payload, { instanceId, severity, persist: true });

  const ping = async (ip) => {
    try { return (await ctx.connectors.net.ping(ip, { timeoutMs: 1000 })).alive === true; } catch { return false; }
  };

  async function call(principal, [name, args]) {
    try {
      const r = await ctx.mcp.callTool(name, args, principal);
      if (!r?.found) return 'TOOL_UNAVAILABLE';
      return r.isError ? String(r.message).slice(0, 200) : null;
    } catch (e) { return e.code ?? 'error'; }
  }

  /** L'administrateur qui a armé le plan l'est-il toujours ? */
  async function stillAdmin(user) {
    if (!ctx.users?.resolve) return true;
    const u = await ctx.users.resolve(user.userId);
    return !!u && u.isActive && u.role === 'admin';
  }

  /** Lance une séquence. `simulate` : journal seulement, aucun appel d'outil. `manual` : arrêt sans rallumage. */
  async function start(instance, plan, { reason, simulate, manual = false }) {
    if (!simulate && (!plan.armed || !plan.armedBy)) simulate = true;
    let blocked = null;
    if (!simulate && !(await stillAdmin(plan.armedBy))) { simulate = true; blocked = 'ARMING_ADMIN_REVOKED'; }
    const run = {
      runId: randomUUID(), startedAt: new Date(now()).toISOString(), reason, simulate, manual, phase: 'shutting', stepIndex: 0, stepStartedAt: null,
      // Copie du plan : une modification pendant la séquence ne la détourne pas.
      plan: { armedBy: plan.armedBy, wake: plan.wake, steps: plan.steps },
      targets: {}, log: [], powerBackAt: null, wakeIndex: null,
    };
    note(run, 'started', { reason, simulate, ...(blocked ? { error: blocked } : {}) });
    await S.saveRun(ctx, instance.id, run);
    emit('shutdown-started', { runId: run.runId, reason, simulate, ...(blocked ? { error: blocked } : {}) }, instance.id, simulate ? 'info' : 'critical');
    return run;
  }

  function note(run, what, detail = {}) {
    run.log.push({ at: new Date(now()).toISOString(), what, ...detail });
    if (run.log.length > 200) run.log.splice(0, run.log.length - 200);
  }
  const mark = (run, t, state, extra = {}) => {
    run.targets[t.id] = { ...run.targets[t.id], ...extra, state, at: now() };
    note(run, state, { target: t.label, ...(extra.error ? { error: extra.error } : {}) });
  };
  const failed = (instance, run, t, error) => emit('step-failed', { runId: run.runId, target: t.label, error }, instance.id);

  /** La machine est-elle vraiment éteinte ? null = invérifiable (pas d'IP, ou ne répondait déjà pas au départ). */
  async function isOff(principal, t, entry) {
    if (t.kind === 'proxmox-guest') {
      const r = await ctx.mcp.callTool('proxmox_ve_list_guests', { instanceId: t.instanceId, limit: 500, fresh: true }, principal);
      if (!r?.found || r.isError) return null;
      const g = (r.value.guests ?? []).find((x) => Number(x.vmid) === t.vmid && x.type === t.guestType);
      return g ? g.status !== 'running' : null;
    }
    if (!t.ip || entry?.pingable !== true) return null;
    return !(await ping(t.ip));
  }

  async function shutdownStep(instance, run, principal) {
    const step = run.plan.steps[run.stepIndex];
    if (!step) { run.phase = run.manual ? 'done' : 'waiting'; note(run, 'all-stopped'); return; }
    if (run.stepStartedAt === null) {
      run.stepStartedAt = now();
      // Cibles d'une même étape en parallèle.
      await Promise.all(step.targets.map(async (t) => {
        if (run.simulate) return mark(run, t, 'simulated');
        const pingable = t.ip ? await ping(t.ip) : null;
        const error = await call(principal, KINDS[t.kind].off(t));
        if (!error) return mark(run, t, 'sent', { pingable });
        // Une machine déjà éteinte ne doit pas être rallumée au retour du courant.
        mark(run, t, pingable === false ? 'skipped' : 'failed', { pingable, error });
        return failed(instance, run, t, error);
      }));
    } else {
      await Promise.all(step.targets.map(async (t) => {
        if (run.targets[t.id]?.state !== 'sent') return;
        if ((await isOff(principal, t, run.targets[t.id])) === true) mark(run, t, 'off');
      }));
    }
    const waiting = step.targets.filter((t) => run.targets[t.id]?.state === 'sent');
    const expired = now() - run.stepStartedAt >= step.timeoutSec * 1000;
    if (waiting.length && !expired) return;
    for (const t of waiting) {
      // Invérifiable : le délai de l'étape fait foi. Vérifiable et toujours allumée : c'est un échec.
      const verifiable = t.kind === 'proxmox-guest' || (t.ip && run.targets[t.id].pingable === true);
      if (verifiable) { mark(run, t, 'failed', { error: 'TIMEOUT' }); failed(instance, run, t, 'TIMEOUT'); } else mark(run, t, 'off');
    }
    run.stepIndex += 1;
    run.stepStartedAt = null;
  }

  /** Cibles d'une étape qui ont reçu un ordre d'arrêt et doivent être rallumées. */
  const toWake = (run, step) => step.targets.filter((t) => ['sent', 'off', 'failed', 'waking'].includes(run.targets[t.id]?.state)
    && (t.kind === 'proxmox-guest' || t.scannerInstanceId));

  async function wakeStep(instance, run, principal) {
    if (run.wakeIndex < 0) { run.phase = 'done'; note(run, 'completed'); emit('completed', { runId: run.runId }, instance.id, 'info'); return; }
    const step = run.plan.steps[run.wakeIndex];
    const pending = toWake(run, step);
    if (run.stepStartedAt === null) run.stepStartedAt = now();
    const expired = now() - run.stepStartedAt >= step.timeoutSec * 1000;
    await Promise.all(pending.map(async (t) => {
      const entry = run.targets[t.id];
      const guest = t.kind === 'proxmox-guest';
      if (entry.state === 'waking') {
        if (!guest && (await ping(t.ip))) return mark(run, t, 'up');
        if (now() - entry.at < RETRY_MS) return undefined;
      } else if (!guest && entry.state !== 'off' && !expired && (await isOff(principal, t, entry)) !== true) {
        return undefined; // encore en cours d'extinction : un paquet de réveil serait ignoré
      }
      const error = await call(principal, guest ? KINDS[t.kind].on(t) : ['network_scanner_wake_host', { instanceId: t.scannerInstanceId, ip: t.ip }]);
      if (!error) return mark(run, t, guest ? 'up' : 'waking');
      // Nœud Proxmox encore en démarrage : on réessaie jusqu'au délai de l'étape.
      if (expired) { mark(run, t, 'wake-failed', { error }); failed(instance, run, t, error); }
      return undefined;
    }));
    const left = toWake(run, step).filter((t) => run.targets[t.id].state !== 'up');
    if (left.length && !expired) return;
    for (const t of left) { mark(run, t, 'wake-failed', { error: 'TIMEOUT' }); failed(instance, run, t, 'TIMEOUT'); }
    run.wakeIndex -= 1;
    run.stepStartedAt = null;
  }

  function beginWake(run) {
    run.phase = 'waking';
    run.stepStartedAt = null;
    run.wakeIndex = Math.min(run.stepIndex, run.plan.steps.length - 1);
    note(run, 'waking');
  }

  /**
   * Avance la séquence. `power` = { onBattery: true|false|null (inconnu), fresh: relevé réel, charge }.
   */
  async function advance(instance, run, power) {
    const principal = run.plan.armedBy ? principalFor(run.plan.armedBy) : null;
    const back = power.fresh && power.onBattery === false;
    if (back) run.powerBackAt ??= now(); else if (power.onBattery === true) run.powerBackAt = null;

    if (run.phase === 'shutting') {
      if (back && !run.manual) { note(run, 'power-restored'); beginWake(run); } else await shutdownStep(instance, run, principal);
    } else if (run.phase === 'waiting') {
      const wake = run.plan.wake;
      if (!wake.enabled) { if (back) { run.phase = 'done'; note(run, 'completed'); emit('completed', { runId: run.runId }, instance.id, 'info'); } }
      else if (back && now() - run.powerBackAt >= wake.stableSec * 1000 && (power.charge === null || power.charge >= wake.minCharge)) beginWake(run);
    } else if (run.phase === 'waking') {
      // Nouvelle coupure pendant le rallumage : la séquence s'arrête, les seuils reprennent la main.
      if (power.onBattery === true) { run.phase = 'aborted'; note(run, 'aborted'); }
      else if (run.simulate) { run.phase = 'done'; note(run, 'completed'); }
      else await wakeStep(instance, run, principal);
    }
    await S.saveRun(ctx, instance.id, run);
    return run;
  }

  return { start, advance };
}
