// Client de l'API REST Gitea (`/api/v1/`) : tout passe par ctx.connectors.rest. La cible vient de la configuration de
// l'instance ; aucune requête ne sort de ce préfixe. Le jeton (déjà déchiffré) n'est jamais journalisé ni renvoyé, et le
// texte distant des erreurs n'est jamais exposé (codes bornés seulement).
import { GtError } from './validate.js';

export { GtError };
const MASK = '********';
const MAX_CACHE = 4000;
const PAGE = 50;
const REDIRECTS = [301, 302, 307];
const VERSION_TTL_MS = 10 * 60_000;

let GAP_MS = 20;
export const setThrottle = (ms) => { GAP_MS = ms; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const channels = new Map();

/** `http(s)://hôte[:port][/préfixe]` sans identifiants, requête ni fragment. Retourne une base terminée par `/`. */
export function baseUrlOf(cfg) {
  const raw = typeof cfg.baseUrl === 'string' ? cfg.baseUrl.trim() : '';
  let u;
  try { u = new URL(raw); } catch { throw new GtError('invalid_target'); }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname || u.username || u.password || u.search || u.hash) throw new GtError('invalid_target');
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}/`;
}

/**
 * Fonctions disponibles selon la version du serveur (liste des runs : 1.25 ; relance : 1.26 ; annulation : absente en 1.27,
 * présente en 29). Version illisible = on essaie, le serveur répondra.
 */
export function featuresOf(version) {
  const m = /^v?(\d+)\.(\d+)/.exec(String(version ?? ''));
  const atLeast = (major, minor) => !m || Number(m[1]) > major || (Number(m[1]) === major && Number(m[2]) >= minor);
  return { runs: atLeast(1, 25), rerun: atLeast(1, 26), cancel: atLeast(1, 28) };
}

/** État par instance : file sérielle, cache ETag, version. Remis à zéro si le jeton, l'adresse ou le TLS changent. */
function channel(key, fingerprint) {
  let c = channels.get(key);
  if (!c || c.fingerprint !== fingerprint) {
    c = { fingerprint, tail: Promise.resolve(), last: 0, cache: new Map(), blockedUntil: 0, version: null, versionAt: 0 };
    channels.set(key, c);
    if (channels.size > 200) channels.delete(channels.keys().next().value);
  }
  return c;
}
export const forgetClient = (key) => channels.delete(key);

export function mapError(status, headers = {}) {
  if (status === 401) return 'AUTH';
  if (status === 429 || (status === 403 && headers['retry-after'])) return 'RATE_LIMIT';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 405) return 'not_mergeable';
  if (status === 409) return 'conflict';
  if (status === 400 || status === 422) return 'invalid_request';
  return `http_${status}`;
}

export function createClient(cfg, ctx, { key = 'default', timeoutMs = 15_000, signal } = {}) {
  const base = baseUrlOf(cfg);
  const apiBase = `${base}api/v1/`;
  const token = typeof cfg.token === 'string' ? cfg.token.trim() : '';
  if (!token || token === MASK || !/^[A-Za-z0-9_]{20,255}$/.test(token)) throw new GtError('AUTH');
  const insecure = cfg.ignoreSslErrors === true;
  const ch = channel(key, `${apiBase}\n${insecure}\n${token}`);

  const enqueue = (fn) => {
    const run = async () => {
      if (signal?.aborted) throw new GtError('TIMEOUT');
      if (ch.blockedUntil > Date.now()) throw new GtError('RATE_LIMIT', 429);
      const wait = ch.last + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      try { return await fn(); } finally { ch.last = Date.now(); }
    };
    const p = ch.tail.then(run, run);
    ch.tail = p.catch(() => {});
    return p;
  };

  const send = async (url, { method, json, headers }) => {
    try {
      return await ctx.connectors.rest.request({
        url, method, json, timeoutMs, insecure, maxBytes: 8 * 1024 * 1024,
        headers: { accept: 'application/json', 'user-agent': 'OlogicOS-gitea', ...headers },
        auth: { type: 'bearer', token },
      });
    } catch (e) { throw new GtError(e.code ?? 'CONNECT'); } // code du connecteur, jamais le message brut
  };

  /** Toute URL (chemin construit ou redirection) doit rester sous `…/api/v1/` de l'instance. */
  const urlOf = (path, query, from = apiBase) => {
    const u = new URL(path, from);
    if (!u.href.startsWith(apiBase)) throw new GtError('invalid_request');
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    return u.href;
  };

  /** Une requête. Les GET sont conditionnels si le serveur envoie un ETag. */
  const exchange = (method, url, json) => enqueue(async () => {
    const cached = method === 'GET' ? ch.cache.get(url) : null;
    let res = await send(url, { method, json, headers: cached ? { 'if-none-match': cached.etag } : {} });
    // Dépôt renommé ou transféré : suivi en lecture seulement.
    for (let i = 0, from = url; i < 2 && method === 'GET' && REDIRECTS.includes(res.status); i++) {
      from = urlOf(String(res.headers.location ?? ''), undefined, from);
      res = await send(from, { method, headers: {} });
    }
    if (res.status === 304 && cached) return { ...cached, status: 200 };
    if (res.status >= 300) {
      const code = mapError(res.status, res.headers);
      if (code === 'RATE_LIMIT') {
        const retry = Number(res.headers?.['retry-after']);
        ch.blockedUntil = Date.now() + (retry > 0 ? retry * 1000 : 60_000);
      }
      throw new GtError(code, res.status);
    }
    const out = { status: res.status, body: res.body, link: res.headers.link ?? null, total: res.headers['x-total-count'] ?? null };
    if (method === 'GET' && res.headers.etag) {
      ch.cache.delete(url);
      ch.cache.set(url, { ...out, etag: res.headers.etag });
      if (ch.cache.size > MAX_CACHE) ch.cache.delete(ch.cache.keys().next().value);
    }
    return out;
  });

  const get = async (path, query) => (await exchange('GET', urlOf(path, query))).body;
  const write = async (method, path, json) => (await exchange(method, urlOf(path), json)).body;

  /**
   * Liste paginée : { items, truncated }. `field` extrait le tableau d'une réponse enveloppée. Les pages sont demandées par
   * numéro (le `Link` de Gitea suit son `ROOT_URL`, qui peut différer de l'adresse configurée) ; le serveur peut plafonner
   * `limit`, d'où la lecture de `Link` et du total avant de s'arrêter.
   */
  const list = async (path, query = {}, { max = 100, field } = {}) => {
    const items = [];
    const limit = Math.min(max, PAGE);
    let more = true;
    for (let page = 1; more && page <= 20 && items.length < max; page++) {
      const r = await exchange('GET', urlOf(path, { ...query, page, limit }));
      const rows = field ? (r.body?.[field] ?? []) : r.body;
      if (!Array.isArray(rows)) throw new GtError('PROTOCOL');
      items.push(...rows);
      const total = Number((field ? r.body?.total_count : null) ?? r.total ?? NaN);
      more = rows.length > 0 && (Number.isFinite(total) ? items.length < total : r.link !== null ? /rel="next"/.test(r.link) : rows.length >= limit);
    }
    return { items: items.slice(0, max), truncated: items.length > max || (items.length >= max && more) };
  };

  const version = async () => {
    if (!ch.version || Date.now() - ch.versionAt > VERSION_TTL_MS) {
      ch.version = String((await get('version'))?.version ?? '').slice(0, 40);
      ch.versionAt = Date.now();
    }
    return ch.version;
  };

  return { base, get, list, write, version, features: async () => featuresOf(await version()) };
}
