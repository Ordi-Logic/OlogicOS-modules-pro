// Sauvegardes planifiées : réglage par instance (collection `schedule`), déclenchement au fil du job de collecte, rétention et
// événements `backup-finished` / `backup-failed` (aussi émis pour les sauvegardes manuelles).
// Le réglage est posé par un administrateur : la sauvegarde planifiée agit avec ses droits sur le dépôt.
import { runBackup } from './backup.js';
import { backupJobs } from './backupJobs.js';
import { startVerify } from './restore.js';
import { audit } from './state.js';

const CALLER = { role: 'admin' };
const H = 3_600_000;
const EMPTY = { databases: [], intervalHours: 24, keep: 7, storage: null, path: '', verify: false };

const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };
/** Empreinte de la cible : une planification ne suit pas un changement de serveur ou de compte. */
// Schéma, utilisateur et hôtes de l'URI : jamais le mot de passe ni les options.
const targetOf = (c = {}) => {
  const m = /^(mongodb(?:\+srv)?:\/\/)(?:([^:@/]*)(?::[^@/]*)?@)?([^/?]*)/.exec(c.connectionUri ?? '');
  return m ? `${m[1]}${m[2] ?? ''}@${m[3]}` : '';
};

export async function getSchedule(ctx, instanceId) {
  const doc = await col(ctx, instanceId, 'schedule')?.findOne({ key: 'config' });
  if (!doc) return { ...EMPTY };
  const { databases, intervalHours, keep, storage, path, target, verify } = doc;
  return { databases, intervalHours, keep, storage, path, target, verify: verify === true };
}

export async function saveSchedule(ctx, instance, { databases, intervalHours, keep, storage, path, verify = false }) {
  const c = col(ctx, instance.id, 'schedule');
  if (!c) throw Object.assign(new Error('DB_UNAVAILABLE'), { code: 'DB_UNAVAILABLE' });
  const value = { databases: [...new Set(databases)], intervalHours, keep, storage: storage ?? null, path: path ?? '', target: targetOf(instance.config), verify: verify === true };
  await c.updateOne({ key: 'config' }, { $set: value }, { upsert: true });
  return value;
}

export function emit(ctx, instance, type, severity, data) {
  const { database } = data;
  ctx.events.emit(`mongodb-manager.${type}`, {
    ...data, instanceName: instance.name, ownerId: instance.ownerId ?? null, visibility: instance.visibility ?? 'shared',
    entity: { type: 'backup-job', id: `${instance.id}/${database}`, name: `${instance.name} / ${database}` },
  }, { instanceId: instance.id, severity, persist: true });
}

/** Fin d'une sauvegarde (planifiée ou manuelle) : audit puis événement. */
export async function finishBackup(ctx, instance, view, by) {
  const ok = view.status === 'done';
  await audit(ctx, instance, 'backup', `${view.database}:${view.storage ?? '-'}`, ok ? 'ok' : view.error, by);
  const base = { database: view.database, at: view.endedAt, scheduled: view.by === 'schedule' };
  if (ok) emit(ctx, instance, 'backup-finished', 'info', { ...base, bytes: view.bytes ?? null, durationMs: view.durationMs ?? null, path: view.path });
  else emit(ctx, instance, 'backup-failed', 'warning', { ...base, error: view.error });
}

/**
 * Rétention : supprime les plus anciens fichiers des sauvegardes PLANIFIÉES de cette base, d'après l'historique du module
 * (jamais un parcours du dossier). Appelée seulement après une réussite ; les sauvegardes manuelles ne sont jamais touchées.
 */
async function prune(ctx, instance, current, keep) {
  const c = col(ctx, instance.id, 'backups');
  if (!c) return;
  const rows = await c.find({ database: current.database, by: 'schedule', status: 'done' }).sort({ createdAt: -1 }).toArray();
  const old = rows.filter((r) => r.id !== current.id && !r.pruned).slice(Math.max(0, keep - 1)).filter((r) => r.path !== current.path);
  for (const r of old) {
    let h;
    try {
      h = await ctx.storage.open(CALLER, r.storage, { write: true });
      await h.remove(r.path).catch((e) => { if (e.code !== 'NOT_FOUND') throw e; });
      await c.updateOne({ id: r.id }, { $set: { pruned: true } });
    } catch (e) { ctx.logger?.warn?.({ err: e.code ?? 'error' }, 'mongodb-manager: rétention ignorée'); } finally { await h?.close().catch(() => {}); }
  }
}

/** Lance les sauvegardes dues. Rend la main dès la mise en file : retourne les promesses de fin (utiles aux tests). */
export async function runDueSchedules(instance, ctx, { now = Date.now(), dump, verifyDeps } = {}) {
  if (!ctx.storage) return [];
  const plan = await getSchedule(ctx, instance.id);
  const marks = plan.databases.length ? col(ctx, instance.id, 'schedule') : null;
  const started = [];
  for (const database of plan.databases) {
    const key = `last:${database}`;
    const last = await marks.findOne({ key });
    if (last && now - last.at < plan.intervalHours * H) continue;
    const mark = () => marks.updateOne({ key }, { $set: { at: now } }, { upsert: true });
    const failed = (error) => emit(ctx, instance, 'backup-failed', 'warning', { database, at: new Date(now).toISOString(), scheduled: true, error });
    if (plan.target !== targetOf(instance.config)) { await mark(); failed('TARGET_CHANGED'); continue; }
    try {
      const { done } = backupJobs.start(ctx, {
        instanceId: instance.id, database, by: 'schedule',
        run: (jctx) => runBackup(jctx, instance, { database, storage: plan.storage, path: plan.path || undefined }, CALLER, dump ? { dump } : {}),
        onDone: async (v) => {
          await finishBackup(ctx, instance, v, 'schedule');
          if (v.status !== 'done') return;
          await prune(ctx, instance, v, plan.keep);
          if (!plan.verify) return;
          // Le test passe par sa propre file : il ne retient pas la sauvegarde suivante.
          try { await startVerify(ctx, instance, v.id, { caller: CALLER, by: 'schedule', deps: verifyDeps }); } catch (e) {
            if (e.code !== 'BUSY') emit(ctx, instance, 'restore-test-failed', 'warning', { database, at: v.endedAt, error: e.code ?? 'error' });
          }
        },
      });
      await mark();
      started.push(done);
    } catch (e) {
      if (e.code === 'BUSY') continue; // sauvegarde de cette base déjà en cours : on repassera
      await mark();
      failed(e.code ?? 'error');
    }
  }
  return started;
}
