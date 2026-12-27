// Restauration d'une sauvegarde de l'historique avec le client `mariadb` / `mysql`, TOUJOURS dans une base créée par l'opération,
// et test de restauration dans une base temporaire. La sauvegarde est du SQL texte, d'où trois protections : empreinte vérifiée,
// refus d'un fichier qui vise une autre base, et `--binary-mode` qui neutralise les commandes du client (`\!`, `system`, `source`).
// Erreurs = codes uniquement.
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { run, rowsOf, detectEngine } from './client.js';
import { probeBinary, tlsArgs, DUMP_MAX_BYTES } from './dump.js';
import { backupJobs, createBackupJobs, isRestorable } from './backupJobs.js';
import { audit } from './state.js';
import { emit } from './schedule.js';
import { MyErr, SYSTEM_DBS, quoteIdent } from './validate.js';

export const RESTORE_TIMEOUT_MS = 30 * 60_000;
const DDL_TIMEOUT_MS = 120_000;
const NEW_DB_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;
// mysqldump d'UNE base n'écrit aucune de ces instructions : les trouver signifie que le fichier agirait hors de la base créée.
const OUTSIDE_RE = /\n(?:USE `|CREATE DATABASE |DROP DATABASE |SET @@GLOBAL\.GTID_PURGED)/;

export const restoreJobs = createBackupJobs({ collection: 'restores' });

export function checkNewDbName(name) {
  if (typeof name !== 'string' || !NEW_DB_RE.test(name) || SYSTEM_DBS.includes(name.toLowerCase())) throw new MyErr('invalid_input', 'base');
  return name;
}

/** Créer une base est une écriture : même opt-in que la console SQL. */
export function assertWritable(instance) {
  if (instance.enabled === false) throw new MyErr('DISABLED');
  if (instance.config?.allowWriteQueries !== true) throw new MyErr('WRITE_DISABLED');
}

export async function pickClient(flavor, probe = probeBinary) {
  for (const bin of flavor === 'mariadb' ? ['mariadb', 'mysql'] : ['mysql', 'mariadb']) if (await probe(bin)) return bin;
  return null;
}

export async function assertContained(file) {
  let carry = '\n';
  await pipeline(createReadStream(file), createGunzip(), new Writable({
    write(chunk, _enc, cb) {
      const text = carry + chunk.toString('latin1');
      if (OUTSIDE_RE.test(text)) return cb(new MyErr('NOT_RESTORABLE'));
      carry = text.slice(-40);
      cb();
    },
  }));
}

export async function mysqlRestore(cfg, { database, file, signal, bin }, { spawn = nodeSpawn, timeoutMs = RESTORE_TIMEOUT_MS } = {}) {
  const args = ['--binary-mode', '--local-infile=0', '--host', String(cfg.host), '--port', String(Number(cfg.port) || 3306), '--user', String(cfg.username),
    '--connect-timeout=8', '--default-character-set=utf8mb4', ...tlsArgs(bin === 'mariadb' ? 'mariadb-dump' : bin, cfg), database];
  const child = spawn(bin, args, { env: { PATH: process.env.PATH ?? '', MYSQL_PWD: String(cfg.password ?? '') }, stdio: ['pipe', 'ignore', 'ignore'], shell: false, signal });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill?.('SIGKILL'); }, timeoutMs);
  timer.unref?.();
  const exit = new Promise((resolve, reject) => {
    child.on('error', () => reject(new MyErr('UNAVAILABLE')));
    child.on('close', resolve);
  });
  // Le client s'arrête à la première erreur : l'écriture sur son entrée échoue alors, le code de sortie fait foi.
  const feed = pipeline(createReadStream(file), createGunzip(), child.stdin).catch(() => false);
  try {
    const [code, fed] = await Promise.all([exit, feed]);
    if (code !== 0 || fed === false || timedOut) throw new MyErr(timedOut ? 'TIMEOUT' : 'RESTORE_FAILED');
  } finally { clearTimeout(timer); }
}

/** Copie la sauvegarde dans `file` (0600) et refuse toute différence avec l'empreinte relevée à la sauvegarde. */
async function fetchArchive(ctx, record, caller, file) {
  const h = await ctx.storage.open(caller, record.storage);
  try {
    const { stream } = await h.read(record.path);
    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({ transform(chunk, _enc, cb) { bytes += chunk.length; if (bytes > DUMP_MAX_BYTES) return cb(new MyErr('TOO_LARGE')); hash.update(chunk); cb(null, chunk); } });
    await pipeline(stream, meter, createWriteStream(file, { mode: 0o600 }), { signal: ctx.signal });
    if (hash.digest('hex') !== record.sha256) throw new MyErr('CHECKSUM_MISMATCH');
  } finally {
    await h.close().catch(() => {});
  }
}

const sql = (ctx, cfg, text, values, database) => run(ctx, cfg, ({ query }) => query(text, values, { timeoutMs: DDL_TIMEOUT_MS }), { timeoutMs: DDL_TIMEOUT_MS }).then(rowsOf);

/**
 * Restaure `record` dans la base `database`, créée ici. `temporary` : test, la base est comptée puis toujours supprimée.
 * → { tables, leftover? }. deps : { restore, pick } injectables pour les tests.
 */
export async function runRestore(ctx, instance, record, { database, caller, temporary = false }, { restore = mysqlRestore, pick = pickClient } = {}) {
  const cfg = instance.config ?? {};
  const engine = detectEngine((await sql(ctx, cfg, 'SELECT VERSION() AS version, @@version_comment AS flavor'))[0]);
  const bin = await pick(engine.flavor);
  if (!bin) throw new MyErr('UNAVAILABLE');
  if ((await sql(ctx, cfg, 'SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [database])).length) throw new MyErr('EXISTS');
  const dir = await mkdtemp(join(tmpdir(), 'ologicos-restore-'));
  let created = false; let ok = false; let result;
  try {
    const file = join(dir, 'dump.sql.gz');
    await fetchArchive(ctx, record, caller, file);
    await assertContained(file);
    await sql(ctx, cfg, `CREATE DATABASE ${quoteIdent(database)}`);
    created = true; // à partir d'ici seulement, la base est la nôtre et peut être supprimée
    await restore(cfg, { database, file, signal: ctx.signal, bin });
    // Un événement restauré s'exécuterait tout seul : ils sont désactivés, à réactiver à la main.
    for (const e of await sql(ctx, cfg, 'SELECT EVENT_NAME AS name FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ?', [database])) {
      await sql(ctx, cfg, `ALTER EVENT ${quoteIdent(database)}.${quoteIdent(e.name)} DISABLE`);
    }
    const [row] = await sql(ctx, cfg, "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'", [database]);
    result = { tables: Number(row?.n ?? 0) };
    ok = true;
  } finally {
    if (created && (temporary || !ok)) {
      try { await sql(ctx, cfg, `DROP DATABASE ${quoteIdent(database)}`); } catch (e) {
        ctx.logger?.warn?.({ err: e.code ?? 'error', database }, 'mysql-manager: base à supprimer à la main');
        if (result) result.leftover = database;
      }
    }
    await rm(dir, { recursive: true, force: true });
  }
  return result;
}

async function recordOf(ctx, instance, backupId) {
  const record = await backupJobs.get(ctx, instance.id, backupId);
  if (!record) throw new MyErr('NOT_FOUND');
  if (!isRestorable(record)) throw new MyErr('NOT_RESTORABLE');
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
