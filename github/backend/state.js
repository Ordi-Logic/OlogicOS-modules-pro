// État en mémoire par instance (dépôts collectés, mémoire des alertes, verrou d'écriture). Persistance Mongo best-effort.
const states = new Map();

export function stateOf(id) {
  let s = states.get(id);
  if (!s) {
    if (states.size >= 200) states.delete(states.keys().next().value);
    s = { snapshot: null, repos: new Map(), list: null, listedAt: 0, failures: 0, prevStatus: null, expiryAlerted: false, running: null, lock: Promise.resolve(), fingerprint: null };
    states.set(id, s);
  }
  return s;
}
export const forget = (id) => states.delete(id);

export function withLock(id, fn) {
  const s = stateOf(id);
  const run = s.lock.then(fn, fn);
  s.lock = run.catch(() => {});
  return run;
}

const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };

export async function persistSnapshot(ctx, id, snapshot) {
  try { await col(ctx, id, 'state')?.updateOne({ key: 'last' }, { $set: { value: snapshot, ts: new Date(snapshot.ts) } }, { upsert: true }); }
  catch (e) { ctx.logger?.warn?.({ err: e.code ?? 'db' }, 'github: persistance ignorée'); }
}

export async function loadLatest(ctx, id) {
  const s = stateOf(id);
  if (s.snapshot) return s.snapshot;
  try {
    const doc = await col(ctx, id, 'state')?.findOne({ key: 'last' });
    if (doc?.value) return doc.value;
  } catch { /* base indisponible */ }
  return null;
}

export async function loadActions(ctx, id, limit = 50) {
  try {
    const rows = await col(ctx, id, 'actions')?.find({}, { sort: { ts: -1 }, limit }).toArray();
    return (rows ?? []).map(({ _id, instanceId, ...r }) => ({ ...r, ts: new Date(r.ts).toISOString() }));
  } catch { return []; }
}

/** Audit : collection durable + événement persisté. `target` ne contient jamais de secret. */
export async function audit(ctx, instance, action, target, result, userId) {
  try { await col(ctx, instance.id, 'actions')?.insertOne({ ts: new Date(), user: userId ?? null, action, target, result }); } catch { /* best-effort */ }
  ctx.events.emit('github.action', { action, target, result, by: userId ?? null }, { instanceId: instance.id, severity: 'info', persist: true });
}
