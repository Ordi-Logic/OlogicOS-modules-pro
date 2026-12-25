// Sauvegardes depuis l'interface : mêmes moteur et file que les outils MCP (backup.js, backupJobs.js). Réservé aux administrateurs.
import { runBackup } from './backup.js';
import { backupJobs, summary } from './backupJobs.js';
import { audit } from './state.js';
import * as V from './validate.js';
import { MongoErr } from './client.js';

const str = (max) => ({ type: 'string', minLength: 1, maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };
const STATUS = { invalid_input: 400, NO_STORAGE: 400, FORBIDDEN: 403, READ_ONLY: 403, NOT_FOUND: 404, BUSY: 409, DISABLED: 409, QUOTA: 429 };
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
    return { backups, storages, defaultStorage: inst.config?.backupStorage ?? null, defaultPath: inst.config?.backupPath ?? '' };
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
        onDone: (v) => audit(ctx, inst, 'backup', `${database}:${v.storage ?? '-'}`, v.status === 'done' ? 'ok' : v.error, by),
      });
      reply.code(202);
      return summary(view);
    } catch (e) { await audit(ctx, inst, 'backup', database, e.code ?? 'error', by); throw e; }
  }));
}
