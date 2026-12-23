// Fichiers d'un projet monté dans le gestionnaire de fichiers : un programme Node exécuté sur la cible (SSH, `docker exec`
// ou API Docker), confiné à `<baseDir>/<app>/current`. Les liens ne sont jamais suivis ; `.env*` et `node_modules` sont cachés.
import { randomBytes } from 'node:crypto';
import { Readable, addAbortSignal } from 'node:stream';
import { PmError, normConfig, appName } from './validate.js';
import { runNode } from './runner.js';

export const CHUNK = 1024 * 1024;

export const AGENT = `
const fs = require('fs'), path = require('path');
const [base, app, op, a = '', b = '', c = ''] = process.argv.slice(1);
const fail = (code) => { throw { code }; };
const hidden = (n) => n === 'node_modules' || n === '.env' || n.startsWith('.env.') || n.startsWith('.ologicos-tmp-');
const lstat = (p) => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
function at(root, rel, creating) {
  if (!rel) return root;
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.includes('\\0'))) fail('INVALID_INPUT');
  if (parts.some(hidden)) fail(creating ? 'FORBIDDEN' : 'NOT_FOUND');
  let dir = root;
  for (const p of parts.slice(0, -1)) {
    dir = path.join(dir, p);
    const s = lstat(dir);
    if (!s) fail('NOT_FOUND');
    if (!s.isDirectory()) fail('NOT_DIR');
  }
  return path.join(dir, parts[parts.length - 1]);
}
const info = (name, s) => {
  const type = s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'link';
  return { name, type, size: type === 'file' ? s.size : null, mtime: s.mtimeMs };
};
const must = (p) => lstat(p) || fail('NOT_FOUND');
function tmpOf(target) {
  if (!/^[a-f0-9]{12}$/.test(b)) fail('INVALID_INPUT');
  return path.join(path.dirname(target), '.ologicos-tmp-' + b);
}
function main(input) {
  const root = fs.realpathSync(path.join(base, app, 'current'));
  if (op === 'list') {
    const dir = at(root, a);
    if (!must(dir).isDirectory()) fail('NOT_DIR');
    const names = fs.readdirSync(dir).filter((n) => !hidden(n)).sort();
    const from = Number(b) || 0;
    const entries = names.slice(from, from + 500).flatMap((n) => { const s = lstat(path.join(dir, n)); return s ? [info(n, s)] : []; });
    return { entries, cursor: from + 500 < names.length ? String(from + 500) : null };
  }
  if (op === 'stat') return info(path.basename(a), must(at(root, a)));
  if (op === 'read') {
    const file = at(root, a);
    const s = must(file);
    if (s.isDirectory()) fail('IS_DIR');
    if (!s.isFile()) fail('FORBIDDEN');
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const buf = Buffer.alloc(Math.max(0, Math.min(Number(c), s.size - Number(b))));
      const n = buf.length ? fs.readSync(fd, buf, 0, buf.length, Number(b)) : 0;
      return { data: buf.subarray(0, n).toString('base64'), size: s.size };
    } finally { fs.closeSync(fd); }
  }
  const target = at(root, a, true);
  if (target === root) fail('INVALID_INPUT');
  if (op === 'put') {
    const tmp = tmpOf(target);
    const flags = c.includes('first') ? 'wx' : fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW;
    fs.writeFileSync(tmp, input, { flag: flags });
    if (c.includes('last')) {
      const prev = lstat(target);
      if (prev && !prev.isFile()) { fs.rmSync(tmp, { force: true }); fail(prev.isDirectory() ? 'IS_DIR' : 'FORBIDDEN'); }
      if (prev) fs.chmodSync(tmp, prev.mode & 0o7777);
      fs.renameSync(tmp, target);
    }
  } else if (op === 'abort') fs.rmSync(tmpOf(target), { force: true });
  else if (op === 'mkdir') fs.mkdirSync(target);
  else if (op === 'rename') { must(target); const to = at(root, b, true); if (lstat(to)) fail('EXISTS'); fs.renameSync(target, to); }
  else if (op === 'remove') { if (must(target).isDirectory()) fs.rmdirSync(target); else fs.unlinkSync(target); }
  else fail('UNSUPPORTED');
  return {};
}
const CODES = { ENOENT: 'NOT_FOUND', EEXIST: 'EXISTS', ENOTEMPTY: 'NOT_EMPTY', ENOTDIR: 'NOT_DIR', EISDIR: 'IS_DIR', EACCES: 'FORBIDDEN', EPERM: 'FORBIDDEN', EROFS: 'READ_ONLY', ENOSPC: 'QUOTA' };
const done = (input) => {
  let out;
  try { out = main(input); } catch (e) { out = { error: CODES[e.code] || (/^[A-Z_]+$/.test(e.code) ? e.code : 'FAILED') }; }
  console.log(JSON.stringify(out));
};
if (op === 'put') { const chunks = []; process.stdin.on('data', (d) => chunks.push(d)).on('end', () => done(Buffer.concat(chunks))); } else done();
`;

/** Pilote au contrat du gestionnaire de fichiers (`list, stat, read, write, mkdir, rename, remove, close`). */
export function createDriver(ctx, instance, app) {
  const { baseDir } = normConfig(instance.config);
  appName(app);
  const call = async (args, opts) => {
    const r = await runNode(ctx, instance, AGENT, [baseDir, app, ...args], { timeoutMs: 120_000, ...opts });
    if (r.error) throw new PmError(r.error);
    return r;
  };
  const join = (dir, name) => (dir ? `${dir}/${name}` : name);
  const entry = (path, e) => ({ name: e.name, path, type: e.type, size: e.size, modifiedAt: new Date(e.mtime) });
  const readChunk = async (p, offset) => {
    const r = await call(['read', p, String(offset), String(CHUNK)]);
    return { data: Buffer.from(r.data, 'base64'), size: r.size };
  };

  return {
    capabilities: { mkdir: 'native', rename: 'native', serverCopy: false, mtime: true },
    async list(p, { cursor } = {}) {
      const r = await call(['list', p, cursor ?? '0']);
      return { cursor: r.cursor, entries: r.entries.map((e) => entry(join(p, e.name), e)) };
    },
    stat: async (p) => entry(p, await call(['stat', p])),
    async read(p) {
      const first = await readChunk(p, 0);
      async function* chunks() {
        let { data } = first;
        let offset = 0;
        while (data.length) {
          yield data;
          offset += data.length;
          if (offset >= first.size) return;
          ({ data } = await readChunk(p, offset));
        }
      }
      return { stream: Readable.from(chunks(), { objectMode: false }), size: first.size };
    },
    async write(p, stream, { signal } = {}) {
      const tmp = randomBytes(6).toString('hex');
      let started = false;
      let pending = [];
      let size = 0;
      const put = async (flags) => {
        await call(['put', p, tmp, flags], { stdin: Buffer.concat(pending) });
        started = true; pending = []; size = 0;
      };
      try {
        // Interrompt aussi l'attente d'un flux qui ne livre plus rien.
        if (signal) addAbortSignal(signal, stream);
        for await (const chunk of stream) {
          pending.push(Buffer.from(chunk)); size += chunk.length;
          if (size >= CHUNK) await put(started ? 'more' : 'first');
        }
        if (signal?.aborted) throw new PmError('ABORTED');
        await put(started ? 'last' : 'first-last');
      } catch (e) {
        if (started) await call(['abort', p, tmp]).catch(() => {});
        throw signal?.aborted ? new PmError('ABORTED') : e;
      }
    },
    mkdir: async (p) => { await call(['mkdir', p]); },
    rename: async (from, to) => { await call(['rename', from, to]); },
    remove: async (p) => { await call(['remove', p]); },
    close: async () => {},
  };
}
