// Persistance (collections préfixées mod_security-shield_*) : dernières données par source, historique, journal des corrections.
const KEEP_DAYS = 90;

export function createStore(ctx) {
  const col = (name) => { try { return ctx.db?.collection(name) ?? null; } catch { return null; } };
  const soft = async (fn, fallback) => { try { return (await fn()) ?? fallback; } catch { return fallback; } };
  return {
    loadSources: () => soft(async () => (await col('sources')?.findOne({ key: 'last' }))?.value, []),
    saveSources: (value) => soft(async () => col('sources')?.updateOne({ key: 'last' }, { $set: { value, ts: new Date() } }, { upsert: true })),
    addHistory: (items) => soft(async () => col('history')?.insertOne({ ts: new Date(), items })),
    history: () => soft(async () => col('history')?.find({}, { sort: { ts: -1 }, limit: 200 }).toArray(), []),
    purge: () => soft(async () => col('history')?.deleteMany({ ts: { $lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } })),
    audit: (entry) => soft(async () => col('actions')?.insertOne({ ts: new Date(), ...entry })),
  };
}
