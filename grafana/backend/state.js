// État par instance (dernier instantané, mémoire des alertes). Persistance ctx.db best-effort.
const MAX_INSTANCES = 200;
const states = new Map();

export function stateOf(id) {
  let s = states.get(id);
  if (!s) {
    if (states.size >= MAX_INSTANCES) states.delete(states.keys().next().value);
    s = { snapshot: null, lastAt: 0, memory: null, running: null };
    states.set(id, s);
  }
  return s;
}
export const forget = (id) => states.delete(id);

export const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };

export async function load(ctx, id, key) {
  try { return (await col(ctx, id, 'state')?.findOne({ key }))?.value ?? null; } catch { return null; }
}
export async function save(ctx, id, key, value) {
  try { await col(ctx, id, 'state')?.updateOne({ key }, { $set: { value, ts: new Date() } }, { upsert: true }); }
  catch (e) { ctx.logger?.warn?.({ err: e.code ?? 'db' }, 'grafana: persistance ignorée'); }
}
export async function loadLatest(ctx, id) {
  const s = stateOf(id);
  s.snapshot ??= await load(ctx, id, 'last');
  return s.snapshot;
}

/** Audit : événement persisté. `target` ne contient jamais de secret. */
export function audit(ctx, instance, action, target, result, userId) {
  ctx.events.emit('grafana.action', { action, target: String(target).slice(0, 100), result, by: userId ?? null }, { instanceId: instance.id, severity: 'info', persist: true });
}
