// Export logique via `pg_dump` (optionnel : le binaire doit exister sur l'hôte/conteneur du backend, sinon 501 UNAVAILABLE).
// Aucun shell : `spawn` avec un tableau d'arguments ; la base est validée, le mot de passe passe par PGPASSWORD (jamais en argv ni en log).
import { spawn as nodeSpawn, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createGzip } from 'node:zlib';
import { PassThrough } from 'node:stream';
import { PgErr, checkDbName, canReadDb } from './validate.js';
import { run, rowsOf } from './client.js';

export const DUMP_TIMEOUT_MS = 10 * 60_000;
export const DUMP_MAX_BYTES = 2 * 1024 ** 3; // 2 Gio
const FORMATS = { plain: { args: ['--format=plain', '--no-owner'], ext: 'sql.gz', mime: 'application/gzip', gzip: true }, custom: { args: ['--format=custom'], ext: 'dump', mime: 'application/octet-stream', gzip: false } };
const SSL = new Set(['disable', 'prefer', 'require', 'verify-ca']);

/** libpq lit un `--dbname` contenant `=` comme une chaîne de connexion (`host=…` détournerait le mot de passe) : on le cite. */
const conninfoDb = (name) => (/=|^postgres(ql)?:\/\//.test(name) ? `dbname='${name.replace(/[\\']/g, '\\$&')}'` : name);
/** Environnement des outils PostgreSQL : le mot de passe passe par PGPASSWORD. */
export const pgEnv = (cfg) => ({ PATH: process.env.PATH ?? '', PGPASSWORD: String(cfg.password ?? ''), PGSSLMODE: SSL.has(cfg.sslMode) ? cfg.sslMode : 'prefer', PGCONNECT_TIMEOUT: '8', PGAPPNAME: 'ologicos' });

const NEWEST_CLIENT = 30;

/** Version majeure du serveur, ou null si elle ne peut pas être lue. */
export async function serverMajor(ctx, cfg) {
  try {
    const r = await run(ctx, cfg, ({ query }) => query("SELECT current_setting('server_version_num')::int AS v"));
    const v = Number(rowsOf(r)[0]?.v);
    return v > 0 ? Math.floor(v / 10_000) : null;
  } catch { return null; }
}

/**
 * Chemin Debian du client de même version que le serveur, sinon du plus proche au-dessus ; à défaut celui du PATH.
 * Un pg_restore plus récent que le serveur envoie des réglages que celui-ci refuse.
 */
export function pgBin(tool, major, exists = existsSync) {
  for (let v = major ?? NEWEST_CLIENT + 1; v <= NEWEST_CLIENT; v++) {
    const path = `/usr/lib/postgresql/${v}/bin/${tool}`;
    if (exists(path)) return path;
  }
  return tool;
}

let available = null; // mémorisé après la première sonde réussie
export const probeDump = (run = execFile) => new Promise((resolve) => run('pg_dump', ['--version'], { timeout: 5000 }, (err) => resolve(!err)));
export const resetProbe = () => { available = null; };

/**
 * Lance l'export. → { stream, filename, mime, done } ; `done` se résout/rejette à la fin du processus (code 0 requis).
 * deps : { spawn, probe } injectables pour les tests.
 */
export async function startDump(cfg, { database, format = 'custom' }, { spawn = nodeSpawn, probe = probeDump, timeoutMs = DUMP_TIMEOUT_MS, maxBytes = DUMP_MAX_BYTES, bin = 'pg_dump' } = {}) {
  checkDbName(database);
  if (!canReadDb(database)) throw new PgErr('FORBIDDEN');
  const fmt = FORMATS[format];
  if (!fmt) throw new PgErr('invalid_input', 'format');
  if (available !== true) { available = await probe(); if (!available) { available = null; throw new PgErr('UNAVAILABLE'); } }
  const port = Number(cfg.port) || 5432;
  const args = ['--host', String(cfg.host), '--port', String(port), '--username', String(cfg.username), '--dbname', conninfoDb(database), '--no-password', ...fmt.args];
  const env = pgEnv(cfg);
  const child = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'ignore'], shell: false });
  const out = new PassThrough();
  out.on('error', () => {}); // le processus peut échouer avant que l'appelant ne lise le flux : `done` porte le code
  let bytes = 0; let settled = false;
  const done = new Promise((resolve, reject) => {
    const fail = (code) => { if (settled) return; settled = true; clearTimeout(timer); child.kill?.('SIGKILL'); out.destroy(new Error(code)); reject(new PgErr(code)); };
    const timer = setTimeout(() => fail('TIMEOUT'), timeoutMs);
    timer.unref?.();
    child.on('error', () => fail('UNAVAILABLE'));
    child.stdout.on('data', (b) => { bytes += b.length; if (bytes > maxBytes) fail('TOO_LARGE'); });
    child.on('close', (c) => { if (settled) return; settled = true; clearTimeout(timer); if (c === 0) resolve({ bytes }); else { out.destroy(new Error('error')); reject(new PgErr('error')); } });
  });
  done.catch(() => undefined); // l'erreur est portée par le flux ; pas de rejet non géré
  if (fmt.gzip) child.stdout.pipe(createGzip()).pipe(out); else child.stdout.pipe(out);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const safe = database.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 63) || 'db';
  return { stream: out, filename: `${safe}-${stamp}.${fmt.ext}`, mime: fmt.mime, done };
}
