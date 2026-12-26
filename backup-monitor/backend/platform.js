// Source « OlogicOS » : les autres modules annoncent leurs sauvegardes par les événements `<module>.backup-finished` et
// `<module>.backup-failed` (aucun import entre modules). Le dernier état de chaque base est gardé en mémoire ; chaque instance
// de ce type l'applique à sa collecte, puis la base de l'instance fait foi.
import { createHash } from 'node:crypto';
import { applyRecord } from './ingest.js';
import { stateOf, loadPushAssets, forgetAssetAndJobs } from './state.js';
import { ASSET_ID } from './validate.js';

const TYPE = /^([a-z0-9-]+)\.backup-(finished|failed)$/;
const MAX_KEYS = 1000;
const latest = new Map(); // `${instanceId source}\0${base}` → { success, last, seq }
let seq = 0;

export const latestSeq = () => seq;
export const resetPlatform = () => { latest.clear(); seq = 0; };

/** Abonné du bus : ne retient que les événements de sauvegarde bien formés. */
export function recordBackupEvent(ev) {
  const m = TYPE.exec(ev?.type ?? '');
  const p = ev?.payload;
  if (!m || !ev.instanceId || typeof p?.database !== 'string' || !p.database) return;
  const t = Date.parse(p.at);
  const ok = m[2] === 'finished';
  const database = p.database.slice(0, 128);
  const full = `${ev.instanceId}/${database}`;
  const assetId = ASSET_ID.test(full) ? full : `${ev.instanceId}/h-${createHash('sha256').update(database).digest('hex').slice(0, 16)}`;
  const rec = {
    assetId, name: `${String(p.instanceName ?? m[1]).slice(0, 60)} / ${database}`.slice(0, 128), assetType: 'db', status: ok ? 'success' : 'failed',
    at: new Date(Number.isFinite(t) ? t : Date.now()).toISOString(), sizeBytes: Number.isFinite(p.bytes) ? p.bytes : null,
    durationSec: Number.isFinite(p.durationMs) ? Math.round(p.durationMs / 1000) : null, error: ok ? null : String(p.error ?? 'error').slice(0, 200),
    origin: { sourceOwnerId: p.ownerId == null ? null : String(p.ownerId), sourceShared: p.visibility === 'shared' },
  };
  const key = `${ev.instanceId}\0${database}`;
  const prev = latest.get(key);
  latest.delete(key);
  if (latest.size >= MAX_KEYS) latest.delete(latest.keys().next().value);
  latest.set(key, { success: ok ? rec : prev?.success ?? null, last: rec, seq: ++seq });
}

/**
 * Ce moniteur peut-il montrer une base de cette source ? Une source partagée : oui. Une source privée : seulement dans un
 * moniteur privé du même propriétaire (ou un moniteur privé sans propriétaire, visible des seuls administrateurs).
 */
export function mayShow(monitor, origin) {
  if (origin?.sourceShared) return true;
  if (monitor.visibility !== 'private') return false;
  return monitor.ownerId == null || String(monitor.ownerId) === origin?.sourceOwnerId;
}

/** Applique les nouveautés à l'instance et retire les actifs qu'elle ne doit plus montrer (visibilité changée). */
export async function syncPlatform(ctx, instance) {
  const st = stateOf(instance.id);
  const from = st.platformSeq ?? 0;
  const upTo = seq;
  for (const e of [...latest.values()].filter((x) => x.seq > from)) {
    if (!mayShow(instance, e.last.origin)) {
      await forgetAssetAndJobs(ctx, instance.id, e.last.assetId);
      continue;
    }
    if (e.success && e.success !== e.last) await applyRecord(ctx, instance, e.success);
    await applyRecord(ctx, instance, e.last);
  }
  st.platformSeq = upTo;
  for (const a of await loadPushAssets(ctx, instance.id)) {
    if (!mayShow(instance, a)) await forgetAssetAndJobs(ctx, instance.id, a.assetId);
  }
}
