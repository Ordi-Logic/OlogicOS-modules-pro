// Persistance (collections préfixées mod_security-shield_*) : dernières données par source, historique, journal des corrections.
const KEEP_DAYS = 90;

export function createStore(ctx) {
  const col = (name) => { try { return ctx.db?.collection(name) ?? null; } catch { return null; } };
  const soft = async (fn, fallback) => { try { return (await fn()) ?? fallback; } catch { return fallback; } };
  /** Écriture demandée par une personne : un échec se dit, il ne s'avale pas. */
  const strict = async (fn) => {
    const c = col('accepted');
    try { if (c) return await fn(c); } catch { /* même code que sans base */ }
    throw Object.assign(new Error('UNAVAILABLE'), { code: 'UNAVAILABLE' });
  };
  return {
    loadAccepted: () => soft(async () => col('accepted')?.find({}).toArray(), []),
    addAccepted: (rule) => strict((c) => c.updateOne({ id: rule.id }, { $set: rule }, { upsert: true })),
    removeAccepted: (id) => strict((c) => c.deleteOne({ id })),
    loadSources: () => soft(async () => (await col('sources')?.findOne({ key: 'last' }))?.value, []),
    saveSources: (value) => soft(async () => col('sources')?.updateOne({ key: 'last' }, { $set: { value, ts: new Date() } }, { upsert: true })),
    addHistory: (items) => soft(async () => col('history')?.insertOne({ ts: new Date(), items })),
    history: () => soft(async () => col('history')?.find({}, { sort: { ts: -1 }, limit: 200 }).toArray(), []),
    purge: () => soft(async () => col('history')?.deleteMany({ ts: { $lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } })),
    audit: (entry) => soft(async () => col('actions')?.insertOne({ ts: new Date(), ...entry })),
  };
}
