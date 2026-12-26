// Sauvegardes planifiées : réglage par instance (collection `schedule`), déclenchement au fil du job de collecte et événements
// `backup-finished` / `backup-failed` (aussi émis pour les sauvegardes manuelles). Pas de rétention : les fichiers `.bak` sont
// écrits sur le serveur SQL, hors de portée du module.
import { runBackup } from './backup.js';
import { backupJobs } from './backupJobs.js';
import { audit } from './state.js';

const H = 3_600_000;
const EMPTY = { databases: [], intervalHours: 24, path: '' };

const col = (ctx, id, name) => { try { return ctx.db?.forInstance(id).collection(name) ?? null; } catch { return null; } };
/** Empreinte de la cible : une planification ne suit pas un changement de serveur ou de compte. */
const targetOf = (c = {}) => `${c.host ?? ''}:${c.port ?? ''}:${c.sqlInstance ?? ''}:${c.username ?? ''}`;

export async function getSchedule(ctx, instanceId) {
  const doc = await col(ctx, instanceId, 'schedule')?.findOne({ key: 'config' });
  if (!doc) return { ...EMPTY };
  const { databases, intervalHours, path, target } = doc;
  return { databases, intervalHours, path, target };
}

export async function saveSchedule(ctx, instance, { databases, intervalHours, path }) {
  const c = col(ctx, instance.id, 'schedule');
  if (!c) throw Object.assign(new Error('DB_UNAVAILABLE'), { code: 'DB_UNAVAILABLE' });
  const value = { databases: [...new Set(databases)], intervalHours, path: path ?? '', target: targetOf(instance.config) };
  await c.updateOne({ key: 'config' }, { $set: value }, { upsert: true });
  return value;
}

function emit(ctx, instance, type, severity, data) {
  const { database } = data;
  ctx.events.emit(`sqlserver-manager.${type}`, {
    ...data, instanceName: instance.name, ownerId: instance.ownerId ?? null, visibility: instance.visibility ?? 'shared',
    entity: { type: 'backup-job', id: `${instance.id}/${database}`, name: `${instance.name} / ${database}` },
  }, { instanceId: instance.id, severity, persist: true });
}

/** Fin d'une sauvegarde (planifiée ou manuelle) : audit puis événement. */
export async function finishBackup(ctx, instance, view, by, action = 'backup') {
  const ok = view.status === 'done';
  await audit(ctx, instance, action, view.database, ok ? 'ok' : view.error, by);
  const base = { database: view.database, at: view.endedAt, scheduled: view.by === 'schedule' };
  if (ok) emit(ctx, instance, 'backup-finished', 'info', { ...base, bytes: view.bytes ?? null, durationMs: view.durationMs ?? null, path: view.path });
  else emit(ctx, instance, 'backup-failed', 'warning', { ...base, error: view.error });
}

/** Lance les sauvegardes dues. Rend la main dès la mise en file : retourne les promesses de fin (utiles aux tests). */
export async function runDueSchedules(instance, ctx, { now = Date.now(), backup = runBackup } = {}) {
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
        run: (jctx) => backup(jctx, instance.config, { database, path: plan.path || undefined }),
        onDone: (v) => finishBackup(ctx, instance, v, 'schedule'),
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
