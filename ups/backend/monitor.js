// Un relevé = lecture de l'onduleur, événements de transition, déclenchement et avancée de la séquence.
import { readUps } from './sources.js';
import { createOrchestrator, isActive } from './orchestrator.js';
import * as S from './store.js';

/** Au-delà, OlogicOS a été arrêté : un « sur batterie » mémorisé ne vaut plus rien. */
const GAP_MS = 2 * 60_000;
const LOST_AFTER = 3;
const HISTORY = 360;

export function createMonitor(ctx, { now = () => Date.now(), read = readUps } = {}) {
  const orchestrator = createOrchestrator(ctx, { now });
  const memory = new Map(); // instanceId → { samples, busy }
  const mem = (id) => memory.get(id) ?? memory.set(id, { samples: [], checking: null, tail: Promise.resolve() }).get(id);
  /** Relevé, lancement et annulation lisent puis réécrivent le même état : un seul à la fois par instance. */
  const exclusive = (id, fn) => {
    const m = mem(id);
    const next = m.tail.then(fn, fn);
    m.tail = next.catch(() => {});
    return next;
  };
  const emit = (type, payload, instanceId, severity) => ctx.events.emit(`ups.${type}`, payload, { instanceId, severity, persist: true });

  function triggerReason(plan, state, reading) {
    const t = plan.triggers;
    if (t.onBatterySec !== null && now() - state.since >= t.onBatterySec * 1000) return 'onBattery';
    const r = reading ?? state.last;
    if (!r) return null;
    if (t.lowBattery && r.lowBattery) return 'lowBattery';
    if (t.runtimeBelowSec !== null && r.runtimeSec !== null && r.runtimeSec <= t.runtimeBelowSec) return 'runtime';
    if (t.chargeBelow !== null && r.charge !== null && r.charge <= t.chargeBelow) return 'charge';
    return null;
  }

  async function tick(instance, { signal } = {}) {
    const state = await S.loadState(ctx, instance.id);
    const at = now();
    if (state.tickAt && at - state.tickAt > GAP_MS) { state.onBattery = null; state.since = null; }

    let reading = null; let error = null;
    try { reading = await read(instance.config, ctx, { signal }); } catch (e) { error = e.code ?? 'error'; }

    if (reading) {
      if (state.lost) emit('comm-restored', {}, instance.id, 'info');
      state.failures = 0; state.lost = false;
      if (reading.onBattery && state.onBattery !== true) {
        state.since = at; state.triggered = false;
        emit('power-lost', { charge: reading.charge, runtimeSec: reading.runtimeSec }, instance.id, 'warning');
      }
      if (!reading.onBattery && state.onBattery === true) emit('power-restored', { charge: reading.charge }, instance.id, 'info');
      if (!reading.onBattery) { state.since = null; state.triggered = false; }
      if (reading.lowBattery && !state.last?.lowBattery) emit('battery-low', { charge: reading.charge }, instance.id, 'critical');
      if (reading.replaceBattery && !state.last?.replaceBattery) emit('battery-replace', {}, instance.id, 'warning');
      state.onBattery = reading.onBattery;
      state.last = reading;
      state.readAt = at;
    } else {
      state.failures = (state.failures ?? 0) + 1;
      if (state.failures >= LOST_AFTER && !state.lost) {
        state.lost = true;
        // Perdue sur batterie : le compte à rebours continue (état mémorisé). Sur secteur : alerte seulement.
        emit('comm-lost', { error, onBattery: state.onBattery === true }, instance.id, state.onBattery === true ? 'critical' : 'warning');
      }
    }
    state.error = error;
    state.tickAt = at;

    let run = state.runId ? await S.loadRun(ctx, instance.id, state.runId) : null;
    if (!isActive(run) && state.onBattery === true && !state.triggered) {
      const plan = await S.loadPlan(ctx, instance.id);
      const reason = plan.steps.length ? triggerReason(plan, state, reading) : null;
      if (reason) {
        run = await orchestrator.start(instance, plan, { reason, simulate: !plan.armed });
        state.runId = run.runId; state.triggered = true;
      }
    }
    if (isActive(run)) {
      run = await orchestrator.advance(instance, run, { onBattery: state.onBattery ?? null, fresh: !!reading, charge: reading?.charge ?? null });
      // Une nouvelle coupure pendant le rallumage doit pouvoir relancer la séquence.
      if (run.phase === 'aborted') state.triggered = false;
    }
    await S.saveState(ctx, instance.id, state);

    if (reading) {
      const m = mem(instance.id);
      m.samples.push({ at, charge: reading.charge, load: reading.load, runtimeSec: reading.runtimeSec, onBattery: reading.onBattery });
      if (m.samples.length > HISTORY) m.samples.shift();
    }
    return { status: state.lost ? 'down' : state.onBattery === true || error ? 'degraded' : 'ok' };
  }

  /** Jamais deux relevés simultanés d'une même instance (bouton « Actualiser » pendant le job). */
  function check(instance, options) {
    const m = mem(instance.id);
    m.checking ??= exclusive(instance.id, () => tick(instance, options)).finally(() => { m.checking = null; });
    return m.checking;
  }

  async function status(id) {
    const state = await S.loadState(ctx, id);
    const run = state.runId ? await S.loadRun(ctx, id, state.runId) : null;
    return {
      reading: state.last ?? null, readAt: state.readAt ?? null, error: state.error ?? null, lost: state.lost === true,
      onBattery: state.onBattery ?? null, since: state.since ?? null, run,
    };
  }

  /** Lancement à la demande (simulation, ou exécution réelle d'un plan armé) : arrêt seul, sans rallumage. */
  const runNow = (instance, options) => exclusive(instance.id, () => launch(instance, options));
  async function launch(instance, { simulate }) {
    const state = await S.loadState(ctx, instance.id);
    if (isActive(state.runId ? await S.loadRun(ctx, instance.id, state.runId) : null)) throw Object.assign(new Error('run_active'), { code: 'run_active' });
    const plan = await S.loadPlan(ctx, instance.id);
    if (!plan.steps.length) throw Object.assign(new Error('empty_plan'), { code: 'empty_plan' });
    if (!simulate && !plan.armed) throw Object.assign(new Error('not_armed'), { code: 'not_armed' });
    const run = await orchestrator.start(instance, plan, { reason: 'manual', simulate, manual: true });
    await S.saveState(ctx, instance.id, { runId: run.runId });
    return run;
  }

  /** Abandon de la séquence en cours : plus aucun ordre n'est envoyé. */
  const cancel = (id) => exclusive(id, () => abort(id));
  async function abort(id) {
    const state = await S.loadState(ctx, id);
    const run = state.runId ? await S.loadRun(ctx, id, state.runId) : null;
    if (!isActive(run)) throw Object.assign(new Error('no_run'), { code: 'no_run' });
    run.phase = 'aborted';
    run.log.push({ at: new Date(now()).toISOString(), what: 'cancelled' });
    await S.saveRun(ctx, id, run);
    return run;
  }

  return { check, status, runNow, cancel, samples: (id) => mem(id).samples, forget: (id) => memory.delete(id) };
}
