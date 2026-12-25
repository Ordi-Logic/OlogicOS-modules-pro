// Appel d'une fonction dédiée de l'hôte (point de terminaison JEA en WinRM, définie à la volée en SSH).
import { runSections } from './collector.js';
import { defineLine } from './functions.js';
import { WinError } from './validate.js';

export async function invoke(ctx, cfg, name, params, timeoutMs) {
  const section = { key: 'fn', commands: [{ name, params }], ...(cfg.transport === 'ssh' ? { prelude: defineLine(name) } : {}) };
  const { fn } = await runSections(ctx, cfg, [section], { timeoutMs });
  // Fonction inconnue du point de terminaison : l'hôte a été préparé avec un script plus ancien.
  if (!fn.text.trim() && fn.errors.some((e) => /CommandNotFound/i.test(e))) throw new WinError('HOST_SCRIPT_OUTDATED');
  return fn;
}

export function parseFnJson(text) {
  try { return JSON.parse(text); } catch { throw new WinError('PROTOCOL'); }
}
