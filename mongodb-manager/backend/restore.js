// Restauration d'une sauvegarde de l'historique avec `mongorestore`, TOUJOURS vers une base qui n'existe pas encore, et test de
// restauration dans une base temporaire. Les noms sont réécrits (`--nsFrom`/`--nsTo`) et seule la base sauvegardée est lue
// (`--nsInclude`). L'URI reste hors argv (fichier 0600). Erreurs = codes uniquement.
import { spawn as nodeSpawn, execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MongoErr, run, withTlsParams } from './client.js';
import { splitUri, DUMP_MAX_BYTES } from './dump.js';
import { backupJobs, createBackupJobs, isRestorable } from './backupJobs.js';
import { audit } from './state.js';
import { emit } from './schedule.js';
import { SYSTEM_DBS } from './validate.js';

export const RESTORE_TIMEOUT_MS = 30 * 60_000;
const DDL_TIMEOUT_MS = 120_000;
const NEW_DB_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;

export const restoreJobs = createBackupJobs({ collection: 'restores' });

export function checkNewDbName(name) {
  if (typeof name !== 'string' || !NEW_DB_RE.test(name) || SYSTEM_DBS.has(name.toLowerCase())) throw new MongoErr('invalid_input', 'base');
  return name;
}

/** Créer une base est une écriture : l'instance doit avoir quitté la lecture seule. */
export function assertWritable(instance) {
  if (instance.enabled === false) throw new MongoErr('DISABLED');
  if (instance.config?.readOnlyMode !== false) throw new MongoErr('read_only');
}

export const probeRestore = () => new Promise((resolve) => execFile('mongorestore', ['--version'], { timeout: 5000 }, (err) => resolve(!err)));
const yamlStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const escapeNs = (s) => String(s).replace(/\\/g, '\\\\').replace(/\*/g, '\\*'); // `*` est le joker des motifs d'espaces de noms

export async function mongoRestore(cfg, { source, database, file, signal }, { spawn = nodeSpawn, timeoutMs = RESTORE_TIMEOUT_MS } = {}) {
  const uri = splitUri(withTlsParams(cfg.connectionUri, { tlsEnabled: cfg.tlsEnabled === true, allowInvalidCertificates: cfg.allowInvalidCertificates === true }));
  const conf = join(dirname(file), 'c.yml');
  await writeFile(conf, `uri: ${yamlStr(uri)}\n`, { mode: 0o600 });
  const args = ['--config', conf, `--archive=${file}`, '--gzip', '--quiet', '--stopOnError',
    `--nsInclude=${escapeNs(source)}.*`, `--nsFrom=${escapeNs(source)}.*`, `--nsTo=${database}.*`];
  await new Promise((resolve, reject) => {
    const child = spawn('mongorestore', args, { env: { PATH: process.env.PATH ?? '' }, stdio: 'ignore', shell: false, signal });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill?.('SIGKILL'); }, timeoutMs);
    timer.unref?.();
    child.on('error', () => { clearTimeout(timer); reject(new MongoErr('UNAVAILABLE')); });
    child.on('close', (code) => { clearTimeout(timer); if (code === 0 && !timedOut) resolve(); else reject(new MongoErr(timedOut ? 'TIMEOUT' : 'RESTORE_FAILED')); });
  });
}

/** Copie la sauvegarde dans `file` (0600) et refuse toute différence avec l'empreinte relevée à la sauvegarde. */
async function fetchArchive(ctx, record, caller, file) {
  const h = await ctx.storage.open(caller, record.storage);
  try {
    const { stream } = await h.read(record.path);
    const hash = createHash('sha256');
    let bytes = 0;
    const meter = new Transform({ transform(chunk, _enc, cb) { bytes += chunk.length; if (bytes > DUMP_MAX_BYTES) return cb(new MongoErr('TOO_LARGE')); hash.update(chunk); cb(null, chunk); } });
    await pipeline(stream, meter, createWriteStream(file, { mode: 0o600 }), { signal: ctx.signal });
    if (hash.digest('hex') !== record.sha256) throw new MongoErr('CHECKSUM_MISMATCH');
  } finally {
    await h.close().catch(() => {});
  }
}

const exists = (ctx, cfg, database) => run(ctx, cfg, async (db) => {
  const r = await db.admin().command({ listDatabases: 1, nameOnly: true }, { maxTimeMS: DDL_TIMEOUT_MS });
  return r.databases.some((d) => d.name.toLowerCase() === database.toLowerCase());
});

/**
 * Restaure `record` dans la base `database`, qui ne doit pas exister. `temporary` : test, la base est comptée puis toujours supprimée.
 * → { tables, leftover? } (`tables` = collections). deps : { restore, probe } injectables pour les tests.
 */
export async function runRestore(ctx, instance, record, { database, caller, temporary = false }, { restore = mongoRestore, probe = probeRestore } = {}) {
  const cfg = instance.config ?? {};
  if (!(await probe())) throw new MongoErr('UNAVAILABLE');
  if (await exists(ctx, cfg, database)) throw new MongoErr('EXISTS');
  const dir = await mkdtemp(join(tmpdir(), 'ologicos-restore-'));
  let started = false; let ok = false; let result;
  try {
    const file = join(dir, 'archive.gz');
    await fetchArchive(ctx, record, caller, file);
    started = true; // MongoDB crée la base à la première écriture : à partir d'ici elle est la nôtre
    await restore(cfg, { source: record.database, database, file, signal: ctx.signal });
    const tables = await run(ctx, cfg, async (db) => (await db.listCollections({}, { nameOnly: true }).toArray()).filter((c) => c.type !== 'view' && !c.name.startsWith('system.')).length, { db: database });
    // mongorestore réussit même si rien ne correspond : une base sans aucune collection n'est pas une restauration.
    if (!tables) throw new MongoErr('RESTORE_FAILED');
    result = { tables };
    ok = true;
  } finally {
    if (started && (temporary || !ok)) {
      try { await run(ctx, cfg, (db) => db.dropDatabase(), { db: database }); } catch (e) {
        ctx.logger?.warn?.({ err: e.code ?? 'error', database }, 'mongodb-manager: base à supprimer à la main');
        if (result) result.leftover = database;
      }
    }
    await rm(dir, { recursive: true, force: true });
  }
  return result;
}

async function recordOf(ctx, instance, backupId) {
  const record = await backupJobs.get(ctx, instance.id, backupId);
  if (!record) throw new MongoErr('NOT_FOUND');
  if (!isRestorable(record)) throw new MongoErr('NOT_RESTORABLE');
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
