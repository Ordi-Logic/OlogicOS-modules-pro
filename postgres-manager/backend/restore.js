// Restauration d'une sauvegarde de l'historique avec `pg_restore`, TOUJOURS dans une base créée par l'opération, et test de
// restauration dans une base temporaire. Seul le format `custom` est accepté : un `.sql` rejoué par `psql` pourrait exécuter
// des commandes sur le serveur d'OlogicOS (`\!`). Le fichier est copié dans un dossier privé et son empreinte vérifiée avant
// usage : ce qui est restauré est exactement ce qui a été contrôlé. Erreurs = codes uniquement.
import { spawn as nodeSpawn, execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { run, rowsOf } from './client.js';
import { pgEnv, pgBin, serverMajor, DUMP_MAX_BYTES } from './dump.js';
import { backupJobs, createBackupJobs, isRestorable } from './backupJobs.js';
import { audit } from './state.js';
import { emit } from './schedule.js';
import { PgErr, canReadDb, quoteIdent } from './validate.js';

export const RESTORE_TIMEOUT_MS = 30 * 60_000;
const DDL_TIMEOUT_MS = 120_000;
// Plus strict que pour la lecture : le nom part aussi en argument de pg_restore, où `=` ouvrirait une chaîne de connexion.
const NEW_DB_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;

export const restoreJobs = createBackupJobs({ collection: 'restores' });

export function checkNewDbName(name) {
  if (typeof name !== 'string' || !NEW_DB_RE.test(name) || !canReadDb(name)) throw new PgErr('invalid_input', 'base');
  return name;
}

/** Créer une base est une écriture : même opt-in que la console SQL. */
export function assertWritable(instance) {
  if (instance.enabled === false) throw new PgErr('DISABLED');
  if (instance.config?.allowWriteQueries !== true) throw new PgErr('WRITE_DISABLED');
}

export const probeRestore = () => new Promise((resolve) => execFile('pg_restore', ['--version'], { timeout: 5000 }, (err) => resolve(!err)));

export function pgRestore(cfg, { database, file, signal, bin = 'pg_restore' }, { spawn = nodeSpawn, timeoutMs = RESTORE_TIMEOUT_MS } = {}) {
  const args = ['--host', String(cfg.host), '--port', String(Number(cfg.port) || 5432), '--username', String(cfg.username), '--dbname', database, '--no-password', '--no-owner', '--exit-on-error', file];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env: pgEnv(cfg), stdio: 'ignore', shell: false, signal });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill?.('SIGKILL'); }, timeoutMs);
    timer.unref?.();
    child.on('error', () => { clearTimeout(timer); reject(new PgErr('UNAVAILABLE')); });
    child.on('close', (code) => { clearTimeout(timer); if (code === 0 && !timedOut) resolve(); else reject(new PgErr(timedOut ? 'TIMEOUT' : 'RESTORE_FAILED')); });
  });
}

/** Copie l'archive dans `file` (0600) et refuse toute différence avec l'empreinte relevée à la sauvegarde. */
async function fetchArchive(ctx, record, caller, file) {
  const h = await ctx.storage.open(caller, record.storage);
  try {
    const { stream } = await h.read(record.path);
    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({ transform(chunk, _enc, cb) { bytes += chunk.length; if (bytes > DUMP_MAX_BYTES) return cb(new PgErr('TOO_LARGE')); hash.update(chunk); cb(null, chunk); } });
    await pipeline(stream, meter, createWriteStream(file, { mode: 0o600 }), { signal: ctx.signal });
    if (hash.digest('hex') !== record.sha256) throw new PgErr('CHECKSUM_MISMATCH');
  } finally {
    await h.close().catch(() => {});
  }
}

const admin = (ctx, cfg, text, values) => run(ctx, cfg, ({ query }) => query(text, values, { timeoutMs: DDL_TIMEOUT_MS }));

/**
 * Restaure `record` dans la base `database`, créée ici. `temporary` : test, la base est comptée puis toujours supprimée.
 * → { tables, leftover? }. deps : { restore, probe } injectables pour les tests.
 */
export async function runRestore(ctx, instance, record, { database, caller, temporary = false }, { restore = pgRestore, probe = probeRestore } = {}) {
  const cfg = instance.config ?? {};
  if (!(await probe())) throw new PgErr('UNAVAILABLE');
  if (rowsOf(await admin(ctx, cfg, 'SELECT 1 FROM pg_database WHERE datname = $1', [database])).length) throw new PgErr('EXISTS');
  const dir = await mkdtemp(join(tmpdir(), 'ologicos-restore-'));
  let created = false; let ok = false; let result;
  try {
    const file = join(dir, 'archive.dump');
    await fetchArchive(ctx, record, caller, file);
    await admin(ctx, cfg, `CREATE DATABASE ${quoteIdent(database)} TEMPLATE template0`);
    created = true; // à partir d'ici seulement, la base est la nôtre et peut être supprimée
    await restore(cfg, { database, file, signal: ctx.signal, bin: pgBin('pg_restore', await serverMajor(ctx, cfg)) });
    const r = await run(ctx, cfg, ({ query }) => query("SELECT count(*)::int AS n FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')"), { database });
    result = { tables: Number(rowsOf(r)[0]?.n ?? 0) };
    ok = true;
  } finally {
    if (created && (temporary || !ok)) {
      try { await admin(ctx, cfg, `DROP DATABASE ${quoteIdent(database)} WITH (FORCE)`); } catch (e) {
        ctx.logger?.warn?.({ err: e.code ?? 'error', database }, 'postgres-manager: base à supprimer à la main');
        if (result) result.leftover = database;
      }
    }
    await rm(dir, { recursive: true, force: true });
  }
  return result;
}

async function recordOf(ctx, instance, backupId) {
  const record = await backupJobs.get(ctx, instance.id, backupId);
  if (!record) throw new PgErr('NOT_FOUND');
  if (!isRestorable(record)) throw new PgErr('NOT_RESTORABLE');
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
