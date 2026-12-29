// ctx.instance est résolu et autorisé par le cœur ; erreurs = codes.
import { loadPlan } from './store.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };

export const getStatus = (_args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, name: ctx.instance.name, ...(await ctx.monitor.status(ctx.instance.id)) }));

export const getPlan = (_args, ctx) => guard(async () => {
  const { armedBy, ...plan } = await loadPlan(ctx, ctx.instance.id);
  return { instanceId: ctx.instance.id, armedBy: armedBy?.username ?? null, ...plan };
});

export const runPlan = (args, ctx) => guard(async () => {
  const run = await ctx.monitor.runNow(ctx.instance, { simulate: args.simulate !== false });
  return { instanceId: ctx.instance.id, runId: run.runId, simulate: run.simulate };
});
