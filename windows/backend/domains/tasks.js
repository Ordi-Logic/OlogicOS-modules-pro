// Tâches planifiées (hors \Microsoft\) : liste, dernier résultat, actions.
import { invoke, parseFnJson } from '../invoke.js';
import { WinError } from '../validate.js';

export const fn = 'Get-OlogicScheduledTasks';
export const everyMs = 15 * 60_000;
export const timeoutMs = 90_000;
export const events = ['windows.task.failed', 'windows.task.recovered'];
export const severity = 'warning';

/** Codes du planificateur qui ne sont pas des échecs : succès, prête, en cours, désactivée, jamais lancée, arrêtée à la demande. */
const NOT_FAILURES = new Set([0, 267008, 267009, 267010, 267011, 267014]);

const text = (v, max = 256) => (v === null || v === undefined ? null : String(v).slice(0, max));
const list = (v) => (v === null || v === undefined ? [] : [].concat(v));

export function parse(json) {
  return {
    tasks: list(json?.items).filter((t) => t && typeof t.Name === 'string').slice(0, 500).map((t) => ({
      path: text(t.Path), name: text(t.Name), state: text(t.State, 32), lastRun: text(t.LastRun, 40), nextRun: text(t.NextRun, 40),
      lastResult: Number.isFinite(Number(t.LastResult)) && t.LastResult !== null ? Number(t.LastResult) : null,
    })).map((t) => ({ ...t, failed: t.state !== 'Disabled' && t.lastRun !== null && t.lastResult !== null && !NOT_FAILURES.has(t.lastResult) }))
      .sort((a, b) => Number(b.failed) - Number(a.failed) || `${a.path}${a.name}`.localeCompare(`${b.path}${b.name}`)),
  };
}

export const problems = (data) => new Map(data.tasks.filter((t) => t.failed).map((t) => [`${t.path}${t.name}`, { task: `${t.path}${t.name}`, result: t.lastResult }]));

export const ACTIONS = ['run', 'stop', 'enable', 'disable'];
// Ni joker, ni caractère interdit par Windows, ni caractère de contrôle (le transport SSH lit une ligne par commande).
const SEGMENT = '[^\\\\/:*?"<>|\\[\\]\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029]{1,238}';
const PATH = new RegExp(`^\\\\(?:${SEGMENT}\\\\)*$`);
const NAME = new RegExp(`^${SEGMENT}$`);

export function checkTask(action, path, name) {
  if (!ACTIONS.includes(action)) throw new WinError('invalid_action');
  if (typeof path !== 'string' || typeof name !== 'string' || !PATH.test(path) || !NAME.test(name)) throw new WinError('invalid_input');
  if (path.toLowerCase().startsWith('\\microsoft\\')) throw new WinError('PROTECTED_TASK');
}

export async function act(ctx, cfg, { action, path, name }) {
  checkTask(action, path, name);
  const r = await invoke(ctx, cfg, 'Invoke-OlogicScheduledTask', { Action: action, TaskPath: path, TaskName: name }, 60_000);
  if (r.errors.length || !r.text.trim()) throw new WinError('TASK_ACTION_FAILED');
  return { ok: true, task: `${path}${name}`, action, state: text(parseFnJson(r.text)?.state, 32) };
}
