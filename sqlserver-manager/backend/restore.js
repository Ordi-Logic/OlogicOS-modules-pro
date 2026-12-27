// Restauration d'un `.bak` de l'historique avec `RESTORE DATABASE`, TOUJOURS dans une base qui n'existe pas encore (jamais de
// `REPLACE`), et test de restauration dans une base temporaire. Le fichier reste sur le serveur SQL : OlogicOS ne peut pas en
// relever l'empreinte, c'est `CHECKSUM` qui détecte un fichier altéré. Chemins et noms logiques passés en paramètres.
import { randomBytes } from 'node:crypto';
import { run, rowsOf, codeOf } from './client.js';
import { backupJobs, createBackupJobs, isRestorable } from './backupJobs.js';
import { audit } from './state.js';
import { emit } from './schedule.js';
import { SqlErr, SYSTEM_DBS, quoteIdent } from './validate.js';

export const RESTORE_TIMEOUT_MS = 900_000;
const DDL_TIMEOUT_MS = 120_000;
const NEW_DB_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,100}$/;

export const restoreJobs = createBackupJobs({ collection: 'restores' });

export function checkNewDbName(name) {
  if (typeof name !== 'string' || !NEW_DB_RE.test(name) || SYSTEM_DBS.has(name.toLowerCase())) throw new SqlErr('invalid_input', 'base');
  return name;
}

/** Créer une base est une écriture : l'instance doit avoir quitté la lecture seule. */
export function assertWritable(instance) {
  if (instance.enabled === false) throw new SqlErr('DISABLED');
  if (instance.config?.readOnlyMode !== false) throw new SqlErr('read_only');
}

const sepOf = (dir) => (/^[A-Za-z]:|^\\\\|\\/.test(dir) ? '\\' : '/');
const EXT = { D: 'mdf', L: 'ldf' };

/** Un fichier neuf par fichier logique du `.bak`, dans les dossiers par défaut du serveur : aucun fichier existant n'est visé. */
export function moveClauses(files, database, dirs) {
  const params = {};
  const suffix = randomBytes(4).toString('hex');
  const clauses = files.map((f, i) => {
    if (!EXT[f.Type]) throw new SqlErr('NOT_RESTORABLE'); // FILESTREAM, plein texte : à restaurer à la main
    const dir = String((f.Type === 'L' ? dirs.log : dirs.data) ?? '').replace(/[\\/]+$/, '');
    if (!dir) throw new SqlErr('UNAVAILABLE');
    params[`name${i}`] = f.LogicalName;
    params[`path${i}`] = `${dir}${sepOf(dir)}${database}_${suffix}_${i}.${EXT[f.Type]}`;
    return `MOVE @name${i} TO @path${i}`;
  });
  return { clauses, params };
}

/**
 * Restaure `record` dans la base `database`, qui ne doit pas exister. `temporary` : test, la base est comptée puis toujours supprimée.
 * → { tables, leftover? }.
 */
export async function runRestore(ctx, instance, record, { database, temporary = false }) {
  const cfg = instance.config ?? {};
  const master = (fn) => run(ctx, cfg, fn, { database: 'master' });
  const exists = () => master(async ({ query }) => rowsOf(await query('SELECT 1 AS x FROM sys.databases WHERE name = @name', { name: database })).length > 0);
  if (await exists()) throw new SqlErr('EXISTS');
  let started = false; let ok = false; let result;
  try {
    await master(async ({ query }) => {
      const files = rowsOf(await query('RESTORE FILELISTONLY FROM DISK = @source', { source: record.path }, { timeoutMs: DDL_TIMEOUT_MS }));
      const dirs = rowsOf(await query("SELECT CONVERT(nvarchar(4000), SERVERPROPERTY('InstanceDefaultDataPath')) AS data, CONVERT(nvarchar(4000), SERVERPROPERTY('InstanceDefaultLogPath')) AS log"))[0] ?? {};
      const { clauses, params } = moveClauses(files, database, dirs);
      if (!clauses.length) throw new SqlErr('NOT_RESTORABLE');
      started = true; // la base n'existait pas : ce qui porte ce nom à partir d'ici vient de cette opération
      await query(`RESTORE DATABASE ${quoteIdent(database)} FROM DISK = @source WITH ${clauses.join(', ')}, CHECKSUM, RECOVERY`, { source: record.path, ...params }, { timeoutMs: RESTORE_TIMEOUT_MS })
        .catch((e) => { const code = codeOf(e); throw new SqlErr(code === 'error' ? 'RESTORE_FAILED' : code); });
    });
    const r = await run(ctx, cfg, ({ query }) => query('SELECT COUNT(*) AS n FROM sys.tables'), { database });
    result = { tables: Number(rowsOf(r)[0]?.n ?? 0) };
    ok = true;
  } finally {
    if (started && (temporary || !ok)) {
      try {
        if (await exists()) {
          await master(async ({ query }) => {
            // Une restauration interrompue laisse la base en état RESTORING : SINGLE_USER échoue alors, DROP reste possible.
            await query(`ALTER DATABASE ${quoteIdent(database)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE`, {}, { timeoutMs: DDL_TIMEOUT_MS }).catch(() => {});
            await query(`DROP DATABASE ${quoteIdent(database)}`, {}, { timeoutMs: DDL_TIMEOUT_MS });
          });
        }
      } catch (e) {
        ctx.logger?.warn?.({ err: e.code ?? 'error', database }, 'sqlserver-manager: base à supprimer à la main');
        if (result) result.leftover = database;
      }
    }
  }
  return result;
}

async function recordOf(ctx, instance, backupId) {
  const record = await backupJobs.get(ctx, instance.id, backupId);
  if (!record) throw new SqlErr('NOT_FOUND');
  if (!isRestorable(record)) throw new SqlErr('NOT_RESTORABLE');
  return record;
}

/** Met en file la restauration vers la nouvelle base `database`. → { view, done } */
export async function startRestore(ctx, instance, backupId, database, { caller, by, user, deps }) {
  assertWritable(instance);
  checkNewDbName(database);
  const record = await recordOf(ctx, instance, backupId);
  return restoreJobs.start(ctx, {
    instanceId: instance.id, database, by, meta: { kind: 'restore', backupId },
    run: (jctx) => runRestore(jctx, instance, record, { database, caller }, deps),
    onDone: (v) => audit(ctx, instance, 'backup.restore', `${record.database}>${database}`, v.status === 'done' ? 'ok' : v.error, user ?? by),
  });
}

/** Met en file le test de restauration d'une sauvegarde ; le résultat est inscrit sur la sauvegarde. */
export async function startVerify(ctx, instance, backupId, { caller, by, user, deps }) {
  assertWritable(instance);
  const record = await recordOf(ctx, instance, backupId);
  const temp = `ologicos_verify_${randomBytes(6).toString('hex')}`;
  return restoreJobs.start(ctx, {
    instanceId: instance.id, database: record.database, by, meta: { kind: 'verify', backupId },
    run: (jctx) => runRestore(jctx, instance, record, { database: temp, caller, temporary: true }, deps),
    onDone: async (v) => {
      const ok = v.status === 'done';
      await backupJobs.annotate(ctx, instance.id, backupId, { verifyStatus: ok ? 'ok' : 'failed', verifiedAt: v.endedAt, verifyError: ok ? null : v.error, tables: ok ? v.tables : null });
      await audit(ctx, instance, 'backup.verify', record.database, ok ? 'ok' : v.error, user ?? by);
      if (!ok) emit(ctx, instance, 'restore-test-failed', 'warning', { database: record.database, at: v.endedAt, error: v.error });
    },
  });
}
