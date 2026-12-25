// Inventaires lents (tâches planifiées, …) : une fonction dédiée par domaine, un cache par instance et par domaine,
// et des alertes aux transitions. Partagé par le job `inventory`, les routes et les outils MCP.
// La collecte principale (collector.js) n'en est pas alourdie.
import { invoke, parseFnJson } from './invoke.js';
import { normConfig, WinError } from './validate.js';
import { stateOf } from './state.js';
import * as tasks from './domains/tasks.js';
import * as security from './domains/security.js';
import * as health from './domains/health.js';
import * as hyperv from './domains/hyperv.js';

/** Un domaine : { fn, everyMs, timeoutMs, parse(json), problems?(data, ctx), unknown?(data, key), events?: [alerte, rétablissement] ou (clé) => paire, entityId?(clé) }. */
export const DOMAINS = { tasks, security, health, hyperv };

const col = (ctx, id) => { try { return ctx.db?.forInstance(id).collection('state') ?? null; } catch { return null; } };
const empty = () => ({ checkedAt: null, attemptAt: 0, data: null, error: null, problems: [] });
const running = new Map();
const keyOf = (id, domain) => `${id}:${domain}`;

export async function load(ctx, id, domain) {
  const s = stateOf(id);
  s.inventory ??= {};
  if (s.inventory[domain]) return s.inventory[domain];
  let value = null;
  try { value = (await col(ctx, id)?.findOne({ key: `inventory:${domain}` }))?.value ?? null; } catch { /* base indisponible */ }
  s.inventory[domain] ??= { ...empty(), ...value };
  return s.inventory[domain];
}

async function save(ctx, id, domain, patch) {
  const value = Object.assign(await load(ctx, id, domain), patch);
  try { await col(ctx, id)?.updateOne({ key: `inventory:${domain}` }, { $set: { value, ts: new Date() } }, { upsert: true }); }
  catch (e) { ctx.logger?.warn?.({ err: e.code ?? 'db' }, 'windows: persistance d\'inventaire ignorée'); }
  ctx.events.emit('windows.metrics', { inventory: domain }, { instanceId: id, severity: 'info' });
}

/** Alertes aux transitions : une émission quand un problème apparaît, une quand il disparaît. `known` : clés déjà signalées. */
export function alertTransitions(ctx, id, { events, entityId = (key) => key, severity }, known, problems) {
  const before = new Set(known);
  const pair = typeof events === 'function' ? events : () => events;
  const opts = (s) => ({ instanceId: id, severity: s, persist: true });
  for (const [key, payload] of problems) if (!before.has(key)) ctx.events.emit(pair(key)[0], { entity: { id: entityId(key) }, ...payload }, opts(severity));
  for (const key of before) if (!problems.has(key)) ctx.events.emit(pair(key)[1], { entity: { id: entityId(key) } }, opts('info'));
  return [...problems.keys()];
}

/** Interroge l'hôte. Les appels simultanés d'un même domaine partagent la même exécution. */
export function refresh(ctx, instance, domain) {
  const id = instance.id;
  const key = keyOf(id, domain);
  if (running.has(key)) return running.get(key);
  const d = DOMAINS[domain];
  const work = (async () => {
    const cache = await load(ctx, id, domain);
    cache.attemptAt = Date.now();
    let data; let cfg;
    try {
      cfg = normConfig(instance.config);
      const fn = await invoke(ctx, cfg, d.fn, {}, d.timeoutMs);
      // Chaque fonction rend toujours un objet : aucune sortie = échec, jamais « liste vide ».
      if (!fn.text.trim()) throw new WinError('COLLECT_DENIED');
      data = d.parse(parseFnJson(fn.text));
    } catch (e) {
      await save(ctx, id, domain, { error: e.code ?? 'error' });
      throw e;
    }
    const patch = { data, checkedAt: new Date().toISOString(), error: null };
    if (d.problems) {
      const found = await d.problems(data, { ctx, id, cfg });
      for (const k of cache.problems) if (!found.has(k) && d.unknown?.(data, k)) found.set(k, {});
      patch.problems = alertTransitions(ctx, id, d, cache.problems, found);
    }
    await save(ctx, id, domain, patch);
    return cache;
  })().finally(() => running.delete(key));
  running.set(key, work);
  return work;
}

export const isDue = (cache, everyMs, now = Date.now()) => now - (cache.attemptAt || 0) >= everyMs;

export const everyOf = (domain, cache) => (typeof DOMAINS[domain].everyMs === 'function' ? DOMAINS[domain].everyMs(cache) : DOMAINS[domain].everyMs);

/** Vue exposée en HTTP et en MCP. */
export async function view(ctx, id, domain) {
  const c = await load(ctx, id, domain);
  return { instanceId: id, checkedAt: c.checkedAt, error: c.error, data: c.data, refreshing: running.has(keyOf(id, domain)) };
}

const sweeping = new Set();
/** Lance les inventaires dus, l'un après l'autre (une seule session à la fois sur l'hôte). */
export async function refreshDue(ctx, instance) {
  if (sweeping.has(instance.id)) return; // le tick précédent n'a pas fini
  sweeping.add(instance.id);
  try { await sweep(ctx, instance); } finally { sweeping.delete(instance.id); }
}

async function sweep(ctx, instance) {
  for (const domain of Object.keys(DOMAINS)) {
    const cache = await load(ctx, instance.id, domain);
    if (!isDue(cache, everyOf(domain, cache))) continue;
    try { await refresh(ctx, instance, domain); }
    catch (e) { ctx.logger?.warn?.({ code: e.code ?? 'error', domain }, 'windows: inventaire en échec'); }
  }
}
