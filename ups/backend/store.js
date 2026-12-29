// Persistance par instance : plan, état surveillé et exécutions. Tout survit à un redémarrage d'OlogicOS.
import { DEFAULT_PLAN } from './plan.js';

const col = (ctx, id, name) => ctx.db.forInstance(id).collection(name);
const strip = (d) => { if (!d) return null; const { _id, instanceId, ...rest } = d; return rest; };

export const loadPlan = async (ctx, id) => ({ ...DEFAULT_PLAN, ...strip(await col(ctx, id, 'plans').findOne({})) });
export const savePlan = (ctx, id, plan) => col(ctx, id, 'plans').updateOne({}, { $set: plan }, { upsert: true });

export const loadState = async (ctx, id) => strip(await col(ctx, id, 'state').findOne({})) ?? {};
export const saveState = (ctx, id, state) => col(ctx, id, 'state').updateOne({}, { $set: state }, { upsert: true });

export const saveRun = (ctx, id, run) => col(ctx, id, 'runs').updateOne({ runId: run.runId }, { $set: run }, { upsert: true });
export const loadRun = async (ctx, id, runId) => strip(await col(ctx, id, 'runs').findOne({ runId }));
export const listRuns = async (ctx, id, limit = 20) => (await col(ctx, id, 'runs').find({}, { sort: { startedAt: -1 }, limit }).toArray()).map(strip);
