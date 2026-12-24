// Catalogue public des plugins Traefik (API non documentée : toute entrée inattendue est ignorée, jamais propagée).
import { parse } from 'yaml';
import { TraefikError, isModuleName, isPluginVersion } from './validate.js';

export const CATALOG_URL = 'https://plugins.traefik.io/api/services/plugins';
const TTL_MS = 3600_000;
const PAGE = 30;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Options de l'exemple (`http.middlewares.<x>.plugin.<y>`), base du formulaire ; `null` si illisible. */
export function exampleTemplate(yaml) {
  try {
    const doc = parse(String(yaml), { maxAliasCount: 10 });
    for (const mw of Object.values(doc?.http?.middlewares ?? {})) {
      const options = isObject(mw?.plugin) ? Object.values(mw.plugin)[0] : null;
      if (isObject(options) && JSON.stringify(options).length <= 16_384) return JSON.parse(JSON.stringify(options));
    }
  } catch { /* exemple mal formé : saisie en JSON */ }
  return null;
}

/** Champs utiles seulement (jamais le readme) ; les plugins de type « provider » sont hors périmètre. */
function reduce(x) {
  if (x?.type !== 'middleware' || !isModuleName(x.name)) return null;
  const versions = (Array.isArray(x.versions) ? x.versions : []).filter(isPluginVersion).slice(0, 50);
  if (!versions.length) return null;
  return {
    moduleName: x.name, displayName: text(x.displayName, 100) || x.name, summary: text(x.summary, 300), author: text(x.author, 100),
    stars: Number(x.stars) || 0, latestVersion: versions.includes(x.latestVersion) ? x.latestVersion : versions[0], versions,
    example: text(x.snippet?.yaml, 4000), template: exampleTemplate(text(x.snippet?.yaml, 16_384)),
  };
}

export function createCatalog(ctx, { now = Date.now } = {}) {
  let cache = null; // { at, items }
  async function items() {
    if (cache && now() - cache.at < TTL_MS) return cache.items;
    try {
      const res = await ctx.connectors.rest.request({ url: CATALOG_URL, timeoutMs: 20_000, throwOnHttpError: false });
      const list = res.ok && Array.isArray(res.body) ? res.body.map(reduce).filter(Boolean) : [];
      if (!list.length) throw new TraefikError('CATALOG_UNAVAILABLE');
      cache = { at: now(), items: list.sort((a, b) => b.stars - a.stars) };
    } catch {
      if (!cache) throw new TraefikError('CATALOG_UNAVAILABLE'); // sinon : copie périmée
    }
    return cache.items;
  }
  return {
    async search({ q = '', page = 1 } = {}) {
      const needle = String(q).trim().toLowerCase().slice(0, 100);
      const all = (await items()).filter((p) => !needle || `${p.moduleName} ${p.displayName} ${p.summary} ${p.author}`.toLowerCase().includes(needle));
      const n = Math.max(1, Number(page) | 0);
      return { total: all.length, page: n, pageSize: PAGE, plugins: all.slice((n - 1) * PAGE, n * PAGE) };
    },
    async find(moduleName) { return (await items()).find((p) => p.moduleName === moduleName) ?? null; },
  };
}
