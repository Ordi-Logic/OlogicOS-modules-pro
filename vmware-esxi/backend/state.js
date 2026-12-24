// État en mémoire par instance ; la persistance Mongo (ctx.db) est au mieux : le module reste utilisable sans.
const MAX_RING = 120;
const MAX_INSTANCES = 200;
const MAX_SEEN = 500;
const states = new Map();

export function stateOf(id) {
  let s = states.get(id);
  if (!s) {
    if (states.size >= MAX_INSTANCES) states.delete(states.keys().next().value);
    s = { snapshot: null, ring: [], lastAt: 0, failures: 0, prevStatus: null, license: null, licenseAt: 0, purgeAt: 0, running: null, activeStorage: new Set(), seenTasks: null, recent: new Map(), kv: new Map() };
    states.set(id, s);
  }
  return s;
}
export const forgetState = (id) => states.delete(id);

/** Mémorise une action du module sur une VM (un arrêt voulu n'est pas « inattendu »). */
export function noteAction(id, vm) {
  const s = stateOf(id);
  s.recent.set(String(vm), Date.now());
  if (s.recent.size > MAX_SEEN) s.recent.delete(s.recent.keys().next().value);
}

export function rememberTasks(id, ids) {
  const s = stateOf(id);
  s.seenTasks = new Set([...(s.seenTasks ?? []), ...ids].slice(-MAX_SEEN));
}

const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };

export async function persistSnapshot(ctx, id, snapshot, sample) {
  const s = stateOf(id);
  s.ring.push(sample);
  if (s.ring.length > MAX_RING) s.ring.shift();
  try {
    await col(ctx, id, 'samples')?.insertOne({ ...sample, ts: new Date(sample.ts) });
    await col(ctx, id, 'state')?.updateOne({ key: 'last' }, { $set: { value: snapshot, ts: new Date(snapshot.ts) } }, { upsert: true });
    if (Date.now() - s.purgeAt > 3_600_000) {
      s.purgeAt = Date.now();
      await col(ctx, id, 'actions')?.deleteMany({ ts: { $lt: new Date(Date.now() - 30 * 86_400_000) } });
    }
  } catch (e) { ctx.logger?.warn?.({ err: e.code ?? 'db' }, 'vmware-esxi: persistance ignorée'); }
}

export async function loadValue(ctx, id, key) {
  const { kv } = stateOf(id);
  if (kv.has(key)) return kv.get(key);
  try {
    const doc = await col(ctx, id, 'state')?.findOne({ key });
    if (doc?.value !== undefined && doc?.value !== null) { kv.set(key, doc.value); return doc.value; }
  } catch { /* base indisponible */ }
  return null;
}

export async function saveValue(ctx, id, key, value) {
  stateOf(id).kv.set(key, value);
  try { await col(ctx, id, 'state')?.updateOne({ key }, { $set: { value, ts: new Date() } }, { upsert: true }); } catch { /* idem */ }
}

export async function dropValue(ctx, id, key) {
  stateOf(id).kv.delete(key);
  try { await col(ctx, id, 'state')?.deleteMany({ key }); } catch { /* idem */ }
}

export async function loadLatest(ctx, id) {
  const s = stateOf(id);
  if (s.snapshot) return s.snapshot;
  try {
    const doc = await col(ctx, id, 'state')?.findOne({ key: 'last' });
    if (doc?.value) { s.snapshot = doc.value; return s.snapshot; }
  } catch { /* idem */ }
  return null;
}

export async function loadHistory(ctx, id, limit = 60) {
  const s = stateOf(id);
  if (s.ring.length) return s.ring.slice(-limit);
  try {
    const rows = await col(ctx, id, 'samples')?.find({}, { sort: { ts: -1 }, limit }).toArray();
    if (rows?.length) return rows.reverse().map(({ _id, instanceId, ...r }) => ({ ...r, ts: new Date(r.ts).toISOString() }));
  } catch { /* idem */ }
  return [];
}

export async function audit(ctx, instance, action, target, result, userId) {
  try { await col(ctx, instance.id, 'actions')?.insertOne({ ts: new Date(), user: userId ?? null, action, target, result }); } catch { /* l'événement persisté reste */ }
  ctx.events.emit('vmware-esxi.action', { action, target, result, by: userId ?? null }, { instanceId: instance.id, severity: 'info', persist: true });
}
