// Client de l'API REST GitHub : tout passe par ctx.connectors.rest. Cible FIXE (aucune URL configurable : pas de SSRF).
// Le jeton vient de la config d'instance (déjà déchiffrée) ; il n'est jamais journalisé ni renvoyé, et le texte distant
// des erreurs n'est jamais exposé (codes bornés seulement).
import { GhError } from './validate.js';

export { GhError };
export const API_ORIGIN = 'https://api.github.com';
const MASK = '********';
const MAX_CACHE = 4000;
const REDIRECTS = [301, 302, 307];

let GAP_MS = 50;
export const setThrottle = (ms) => { GAP_MS = ms; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const channels = new Map();

/** État par instance : file sérielle, cache ETag, quota, expiration du jeton. Remis à zéro si le jeton change. */
function channel(key, token) {
  let c = channels.get(key);
  if (!c || c.token !== token) {
    c = { token, tail: Promise.resolve(), last: 0, cache: new Map(), blockedUntil: 0, remaining: null, resetAt: null, expiresOn: null, scopes: null };
    channels.set(key, c);
    if (channels.size > 200) channels.delete(channels.keys().next().value);
  }
  return c;
}
export const forgetClient = (key) => channels.delete(key);

export function mapError(status, headers = {}, body = null) {
  if (status === 401) return 'AUTH';
  if (status === 429 || (status === 403 && (String(headers['x-ratelimit-remaining']) === '0' || headers['retry-after']))) return 'RATE_LIMIT';
  if (status === 403) {
    if (headers['x-github-sso']) return 'SSO_REQUIRED';
    // Le texte distant sert uniquement à choisir le code, il n'est jamais renvoyé.
    const msg = String(body?.message ?? '');
    if (/forbids access via|personal access token/i.test(msg) && /organization|enterprise/i.test(msg)) return 'ORG_TOKEN_POLICY';
    return 'FORBIDDEN';
  }
  if (status === 404) return 'NOT_FOUND';
  if (status === 405) return 'not_mergeable';
  if (status === 409) return 'conflict';
  if (status === 400 || status === 422) return 'invalid_request';
  return `http_${status}`;
}

const nextLink = (header) => /<([^>]+)>\s*;\s*rel="next"/.exec(String(header ?? ''))?.[1] ?? null;

export function createClient(cfg, ctx, { key = 'default', timeoutMs = 15_000, signal } = {}) {
  const token = typeof cfg.token === 'string' ? cfg.token.trim() : '';
  if (!token || token === MASK || !/^[A-Za-z0-9_]{20,255}$/.test(token)) throw new GhError('AUTH');
  const ch = channel(key, token);

  const note = (headers) => {
    if (headers['x-ratelimit-remaining'] !== undefined) ch.remaining = Number(headers['x-ratelimit-remaining']);
    if (headers['x-ratelimit-reset']) ch.resetAt = Number(headers['x-ratelimit-reset']) * 1000;
    // « 2027-01-31 12:00:00 UTC » ou « … -0500 ».
    const exp = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (UTC|[+-]\d{4})$/.exec(String(headers['github-authentication-token-expiration'] ?? ''));
    if (exp) ch.expiresOn = new Date(`${exp[1]}T${exp[2]}${exp[3] === 'UTC' ? 'Z' : `${exp[3].slice(0, 3)}:${exp[3].slice(3)}`}`).toISOString();
    if (typeof headers['x-oauth-scopes'] === 'string') ch.scopes = headers['x-oauth-scopes'].slice(0, 500);
  };

  const enqueue = (fn) => {
    const run = async () => {
      if (signal?.aborted) throw new GhError('TIMEOUT');
      if (ch.blockedUntil > Date.now()) throw new GhError('RATE_LIMIT', 429);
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
        url, method, json, timeoutMs, maxBytes: 8 * 1024 * 1024,
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'OlogicOS-github', 'x-github-api-version': '2022-11-28', ...headers },
        auth: { type: 'bearer', token },
      });
    } catch (e) { throw new GhError(e.code ?? 'CONNECT'); } // code du connecteur, jamais le message brut
  };

  const urlOf = (path, query) => {
    const u = new URL(path, `${API_ORIGIN}/`);
    if (u.origin !== API_ORIGIN) throw new GhError('invalid_request');
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    return u.href;
  };

  /** Une requête. Les GET sont conditionnels (ETag) : un 304 ne consomme pas le quota. */
  const exchange = (method, url, json) => enqueue(async () => {
    const cached = method === 'GET' ? ch.cache.get(url) : null;
    let res = await send(url, { method, json, headers: cached ? { 'if-none-match': cached.etag } : {} });
    // Dépôt renommé ou transféré : suivi en lecture seulement, et sur le même hôte.
    for (let i = 0; i < 2 && method === 'GET' && REDIRECTS.includes(res.status); i++) {
      const to = urlOf(String(res.headers.location ?? ''));
      res = await send(to, { method, headers: {} });
    }
    note(res.headers ?? {});
    if (res.status === 304 && cached) return { status: 200, body: cached.body, link: cached.link };
    if (res.status >= 300) {
      const code = mapError(res.status, res.headers, res.body);
      if (code === 'RATE_LIMIT') {
        const retry = Number(res.headers['retry-after']);
        ch.blockedUntil = retry > 0 ? Date.now() + retry * 1000 : (ch.resetAt > Date.now() ? ch.resetAt : Date.now() + 60_000);
      }
      throw new GhError(code, res.status);
    }
    const link = res.headers.link ?? null;
    if (method === 'GET' && res.headers.etag) {
      ch.cache.delete(url);
      ch.cache.set(url, { etag: res.headers.etag, body: res.body, link });
      if (ch.cache.size > MAX_CACHE) ch.cache.delete(ch.cache.keys().next().value);
    }
    return { status: res.status, body: res.body, link };
  });

  const get = async (path, query) => (await exchange('GET', urlOf(path, query))).body;
  const write = async (method, path, json) => (await exchange(method, urlOf(path), json)).body;

  /** Liste paginée par l'en-tête Link : { items, truncated }. `field` extrait le tableau d'une réponse enveloppée. */
  const list = async (path, query = {}, { max = 100, field } = {}) => {
    const items = [];
    let url = urlOf(path, { per_page: Math.min(max, 100), ...query });
    for (let page = 0; url && page < 20; page++) {
      const r = await exchange('GET', url);
      const rows = field ? r.body?.[field] : r.body;
      if (!Array.isArray(rows)) throw new GhError('PROTOCOL');
      items.push(...rows);
      const next = nextLink(r.link);
      url = next ? urlOf(next) : null;
      if (items.length >= max) break;
    }
    return { items: items.slice(0, max), truncated: items.length > max || (items.length >= max && !!url) };
  };

  return { get, list, write, meta: () => ({ remaining: ch.remaining, resetAt: ch.resetAt, expiresOn: ch.expiresOn, scopes: ch.scopes, blocked: ch.blockedUntil > Date.now() }) };
}
