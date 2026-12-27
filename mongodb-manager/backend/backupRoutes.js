// Sauvegardes depuis l'interface : mêmes moteur et file que les outils MCP (backup.js, backupJobs.js). Réservé aux administrateurs.
import { runBackup } from './backup.js';
import { backupJobs, summary, restoreSummary } from './backupJobs.js';
import { assertWritable, restoreJobs, startRestore, startVerify } from './restore.js';
import { checkDir } from './backup.js';
import { finishBackup, getSchedule, saveSchedule } from './schedule.js';
import { audit } from './state.js';
import * as V from './validate.js';
import { MongoErr } from './client.js';

const str = (max) => ({ type: 'string', minLength: 1, maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };
const STATUS = { read_only: 403, invalid_input: 400, NO_STORAGE: 400, FORBIDDEN: 403, READ_ONLY: 403, NOT_FOUND: 404, BUSY: 409, EXISTS: 409, NOT_RESTORABLE: 409, UNAVAILABLE: 501, DISABLED: 409, QUOTA: 429 };
const fail = (code) => new MongoErr(code);

export function createBackupRoutes(ctx) {
  const { router, getInstance } = ctx;
  const adminOnly = { preHandler: router.requireRole('admin') };
  const callerOf = (req) => ({ role: req.currentUser?.role ?? null });
  const checkDatabase = (name) => { if (V.SYSTEM_DBS.has(V.checkDbName(name))) throw fail('FORBIDDEN'); return name; };
  const guard = (fn) => async (req, reply) => {
    const inst = await getInstance(req.params.id);
    try { return await fn(inst, req, reply); } catch (e) {
      if (!e.code) throw e;
      throw Object.assign(new Error(e.code), { statusCode: STATUS[e.code] ?? 502 });
    }
  };

  router.get('/instances/:id/backups', { schema: { params }, ...adminOnly }, guard(async (inst, req) => {
    const backups = (await backupJobs.list(ctx, inst.id)).map(summary);
    const storages = (await ctx.storage.list(callerOf(req))).filter((s) => s.access === 'write').map((s) => ({ ref: s.ref, name: s.name }));
    const { target, ...schedule } = await getSchedule(ctx, inst.id);
    const restores = (await restoreJobs.list(ctx, inst.id)).map(restoreSummary);
    return { backups, restores, writeEnabled: inst.config?.readOnlyMode === false, storages, schedule, defaultStorage: inst.config?.backupStorage ?? null, defaultPath: inst.config?.backupPath ?? '' };
  }));

  // Planification : `databases` vide la désactive.
  router.put('/instances/:id/backup-schedule', {
    schema: {
      params,
      body: {
        type: 'object', required: ['databases', 'intervalHours', 'keep'], additionalProperties: false,
        properties: { databases: { type: 'array', maxItems: 20, items: str(130) }, intervalHours: { type: 'integer', minimum: 1, maximum: 720 }, keep: { type: 'integer', minimum: 1, maximum: 100 }, storage: str(200), path: { type: 'string', maxLength: 400 }, verify: { type: 'boolean' } },
      },
    }, ...adminOnly,
  }, guard(async (inst, req) => {
    const by = req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
    const { databases, intervalHours, keep, storage, path, verify } = req.body;
    databases.forEach(checkDatabase);
    if (verify && databases.length) assertWritable(inst);
    if (databases.length) {
      if (!storage) throw fail('NO_STORAGE');
      const writable = (await ctx.storage.list(callerOf(req))).some((s) => s.ref === storage && s.access === 'write');
      if (!writable) throw fail('FORBIDDEN');
    }
    const { target, ...schedule } = await saveSchedule(ctx, inst, { databases, intervalHours, keep, storage, path: path ? checkDir(path) : '', verify });
    await audit(ctx, inst, 'backup.schedule', databases.join(',') || '-', 'ok', by);
    return { schedule };
  }));

  router.post('/instances/:id/backups', {
    schema: { params, body: { type: 'object', required: ['database'], additionalProperties: false, properties: { database: str(130), storage: str(200), path: str(400) } } }, ...adminOnly,
  }, guard(async (inst, req, reply) => {
    const by = req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
    const { path, storage } = req.body;
    let database = req.body.database;
    try {
      if (!inst.enabled) throw fail('DISABLED');
      database = checkDatabase(database);
      if (!(storage ?? inst.config?.backupStorage)) throw fail('NO_STORAGE');
      const caller = callerOf(req); // droits de l'utilisateur sur le dépôt appliqués par ctx.storage
      const { view } = backupJobs.start(ctx, {
        instanceId: inst.id, database, by: 'ui',
        run: (jctx) => runBackup(jctx, inst, { database, storage, path }, caller),
        onDone: (v) => finishBackup(ctx, inst, v, by),
      });
      reply.code(202);
      return summary(view);
    } catch (e) { await audit(ctx, inst, 'backup', database, e.code ?? 'error', by); throw e; }
  }));

  const backupParams = { type: 'object', required: ['id', 'backupId'], properties: { id: str(64), backupId: str(64) } };
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  const callerFor = (req) => ({ role: req.currentUser?.role ?? null });

  router.post('/instances/:id/backups/:backupId/restore', {
    schema: { params: backupParams, body: { type: 'object', required: ['database'], additionalProperties: false, properties: { database: str(101) } } }, ...adminOnly,
  }, guard(async (inst, req, reply) => {
    const { view } = await startRestore(ctx, inst, req.params.backupId, req.body.database, { caller: callerFor(req), by: 'ui', user: userOf(req) });
    reply.code(202);
    return restoreSummary(view);
  }));

  router.post('/instances/:id/backups/:backupId/verify', { schema: { params: backupParams }, ...adminOnly }, guard(async (inst, req, reply) => {
    const { view } = await startVerify(ctx, inst, req.params.backupId, { caller: callerFor(req), by: 'ui', user: userOf(req) });
    reply.code(202);
    return restoreSummary(view);
  }));
}
