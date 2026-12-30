// Client Grafana : tout passe par ctx.connectors.rest. La cible est reconstruite à chaque appel depuis la configuration
// de l'instance ; rien n'est mémorisé ni journalisé. `admin` = compte administrateur serveur (facultatif, auth basic).
export class GrafanaError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

/** `http(s)://hôte[:port][/préfixe]` sans identifiants, requête ni fragment. Retourne une base terminée par `/`. */
export function baseUrlOf(cfg) {
  const raw = typeof cfg.baseUrl === 'string' ? cfg.baseUrl.trim() : '';
  let u;
  try { u = new URL(raw); } catch { throw new GrafanaError('invalid_target'); }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname || u.username || u.password || u.search || u.hash) throw new GrafanaError('invalid_target');
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}/`;
}

const usable = (v) => typeof v === 'string' && v !== '' && v !== '********';
export const hasAdmin = (cfg) => usable(cfg.adminUser) && usable(cfg.adminPassword);
const STATUS = { 401: 'AUTH', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 412: 'CONFLICT', 400: 'invalid_request' };

export function createClient(cfg, ctx, { timeoutMs = 15_000, signal } = {}) {
  const baseUrl = baseUrlOf(cfg);
  const token = typeof cfg.apiToken === 'string' ? cfg.apiToken.trim() : '';
  if (!usable(token)) throw new GrafanaError('AUTH');

  const make = (auth) => {
    /** Réponse brute { status, body } : aucun statut HTTP ne lève. */
    const raw = async (method, path, { query, json, headers, maxBytes = 8 * 1024 * 1024 } = {}) => {
      if (signal?.aborted) throw new GrafanaError('TIMEOUT');
      try {
        return await ctx.connectors.rest.request({
          baseUrl, path, method, query, json, headers, auth: auth(), timeoutMs, maxBytes, insecure: cfg.ignoreSslErrors !== false,
        });
      } catch (e) {
        if (e instanceof GrafanaError) throw e;
        throw new GrafanaError(e.code ?? 'CONNECT'); // code du connecteur, jamais le message brut
      }
    };
    const call = async (method, path, opts) => {
      const res = await raw(method, path, opts);
      if (res.status >= 400) throw new GrafanaError(STATUS[res.status] ?? `http_${res.status}`, res.status);
      return res.body;
    };
    return {
      raw,
      /** Corps JSON (objet ou tableau) ou lève PROTOCOL. */
      get: async (path, query) => {
        const body = await call('GET', path, { query });
        if (typeof body !== 'object' || body === null) throw new GrafanaError('PROTOCOL');
        return body;
      },
      post: (path, json, opts) => call('POST', path, { json: json ?? {}, ...opts }),
      put: (path, json, opts) => call('PUT', path, { json, ...opts }),
      patch: (path, json) => call('PATCH', path, { json }),
      del: (path, opts) => call('DELETE', path, opts),
    };
  };

  return {
    ...make(() => ({ type: 'bearer', token })),
    /** Appels réservés à l'administrateur serveur : lève ADMIN_REQUIRED sans compte configuré. */
    admin: make(() => {
      if (!hasAdmin(cfg)) throw new GrafanaError('ADMIN_REQUIRED');
      return { type: 'basic', username: cfg.adminUser, password: cfg.adminPassword };
    }),
    cfg, baseUrl,
  };
}
