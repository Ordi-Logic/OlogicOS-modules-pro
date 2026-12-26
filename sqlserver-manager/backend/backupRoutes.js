// Sauvegardes depuis l'interface : mêmes moteur et file que les outils MCP (backup.js, backupJobs.js). Réservé aux administrateurs.
import { runBackup } from './backup.js';
import { backupJobs, summary } from './backupJobs.js';
import { audit } from './state.js';
import { checkServerDir } from './backup.js';
import { finishBackup, getSchedule, saveSchedule } from './schedule.js';
import * as V from './validate.js';

const str = (max) => ({ type: 'string', minLength: 1, maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };
const STATUS = { invalid_input: 400, NO_STORAGE: 400, FORBIDDEN: 403, READ_ONLY: 403, NOT_FOUND: 404, BUSY: 409, DISABLED: 409, QUOTA: 429 };
const fail = (code) => new V.SqlErr(code);

export function createBackupRoutes(ctx) {
  const { router, getInstance } = ctx;
  const adminOnly = { preHandler: router.requireRole('admin') };
  const checkDatabase = (name) => { if (V.SYSTEM_DBS.has(V.checkDbName(name).toLowerCase())) throw fail('FORBIDDEN'); return name; };
  const guard = (fn) => async (req, reply) => {
    const inst = await getInstance(req.params.id);
    try { return await fn(inst, req, reply); } catch (e) {
      if (!e.code) throw e;
      throw Object.assign(new Error(e.code), { statusCode: STATUS[e.code] ?? 502 });
    }
  };

  router.get('/instances/:id/backups', { schema: { params }, ...adminOnly }, guard(async (inst) => {
    const backups = (await backupJobs.list(ctx, inst.id)).map(summary);
    const { target, ...schedule } = await getSchedule(ctx, inst.id);
    return { backups, schedule, defaultPath: inst.config?.backupPath ?? '' };
  }));

  // Planification : `databases` vide la désactive.
  router.put('/instances/:id/backup-schedule', {
    schema: {
      params,
      body: {
        type: 'object', required: ['databases', 'intervalHours'], additionalProperties: false,
        properties: { databases: { type: 'array', maxItems: 20, items: str(130) }, intervalHours: { type: 'integer', minimum: 1, maximum: 720 }, path: { type: 'string', maxLength: 400 } },
      },
    }, ...adminOnly,
  }, guard(async (inst, req) => {
    const by = req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
    const { databases, intervalHours, path } = req.body;
    databases.forEach(checkDatabase);
    const { target, ...schedule } = await saveSchedule(ctx, inst, { databases, intervalHours, path: path ? checkServerDir(path) : '' });
    await audit(ctx, inst, 'backup.schedule', databases.join(',') || '-', 'ok', by);
    return { schedule };
  }));

  router.post('/instances/:id/backups', {
    schema: { params, body: { type: 'object', required: ['database'], additionalProperties: false, properties: { database: str(130), path: str(400) } } }, ...adminOnly,
  }, guard(async (inst, req, reply) => {
    const by = req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
    const { path } = req.body;
    let database = req.body.database;
    try {
      if (!inst.enabled) throw fail('DISABLED');
      database = checkDatabase(database);
      const { view } = backupJobs.start(ctx, {
        instanceId: inst.id, database, by: 'ui',
        run: (jctx) => runBackup(jctx, inst.config, { database, path }),
        onDone: (v) => finishBackup(ctx, inst, v, by),
      });
      reply.code(202);
      return summary(view);
    } catch (e) { await audit(ctx, inst, 'backup', database, e.code ?? 'error', by); throw e; }
  }));
}
