import { loadPlan } from './store.js';
import { checkPlan, principalFor } from './plan.js';

export async function poll(instance, ctx, { signal } = {}) {
  return ctx.monitor.check(instance, { signal });
}

/** Contrôle quotidien d'un plan armé : une étape devenue inexécutable se découvre avant la coupure. */
export async function verifyPlan(instance, ctx) {
  const plan = await loadPlan(ctx, instance.id);
  if (!plan.armed || !plan.armedBy) return { status: 'ok' };
  const problems = await checkPlan(ctx, plan, principalFor(plan.armedBy));
  for (const p of problems) ctx.events.emit('ups.step-unavailable', { target: p.label, error: p.reason }, { instanceId: instance.id, severity: 'warning', persist: true });
  return { status: problems.length ? 'degraded' : 'ok' };
}
