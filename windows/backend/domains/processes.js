// Processus et sessions ouvertes : lus à la demande (aucun cache), actions vérifiées sur l'hôte.
import { invoke, parseFnJson } from '../invoke.js';
import { PROTECTED_PROCESSES } from '../functions.js';
import { WinError } from '../validate.js';

const TIMEOUT_MS = 60_000;
const PROTECTED = new Set(PROTECTED_PROCESSES.map((p) => p.toLowerCase()));
const PROCESS_NAME = /^[^*?[\]\u0000-\u001f\u007f\u0085\u2028\u2029]{1,128}$/;
export const SESSION_ACTIONS = ['disconnect', 'logoff'];

const text = (v, max = 256) => (v === null || v === undefined ? null : String(v).slice(0, max));
const num = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : 0);

async function read(ctx, cfg, name) {
  const r = await invoke(ctx, cfg, name, {}, TIMEOUT_MS);
  if (!r.text.trim()) throw new WinError('COLLECT_DENIED');
  return [].concat(parseFnJson(r.text)?.items ?? []).filter((x) => x && Number.isInteger(x.Id));
}

export async function listProcesses(ctx, cfg) {
  return (await read(ctx, cfg, 'Get-OlogicProcesses')).slice(0, 2000).map((p) => ({
    pid: p.Id, name: text(p.Name, 128), user: text(p.User), sessionId: num(p.SessionId), memoryMb: num(p.MemoryMb), cpuPct: num(p.Cpu),
    protected: PROTECTED.has(String(p.Name).toLowerCase()),
  })).sort((a, b) => b.cpuPct - a.cpuPct || b.memoryMb - a.memoryMb);
}

export async function listSessions(ctx, cfg) {
  return (await read(ctx, cfg, 'Get-OlogicSessions')).map((s) => ({ id: s.Id, user: text(s.User), remote: s.Remote === true, since: text(s.Since, 40), processes: num(s.Processes) }))
    .sort((a, b) => a.id - b.id);
}

export async function stopProcess(ctx, cfg, pid, name) {
  if (!Number.isInteger(pid) || pid < 5 || pid > 2147483647 || typeof name !== 'string' || !PROCESS_NAME.test(name)) throw new WinError('invalid_input');
  if (PROTECTED.has(name.toLowerCase())) throw new WinError('PROTECTED_PROCESS');
  const r = await invoke(ctx, cfg, 'Stop-OlogicProcess', { ProcessId: pid, Name: name }, TIMEOUT_MS);
  const out = r.text.trim() ? parseFnJson(r.text) : null;
  if (out?.ok !== true) throw new WinError(['NOT_FOUND', 'PROTECTED_PROCESS'].includes(out?.reason) ? out.reason : 'PROCESS_ACTION_FAILED');
  return { ok: true, pid, name };
}

export async function sessionAction(ctx, cfg, sessionId, action) {
  if (!SESSION_ACTIONS.includes(action)) throw new WinError('invalid_action');
  if (!Number.isInteger(sessionId) || sessionId < 1 || sessionId > 65535) throw new WinError('invalid_input');
  const r = await invoke(ctx, cfg, 'Invoke-OlogicSessionAction', { Action: action, SessionId: sessionId }, TIMEOUT_MS);
  if (!r.text.trim() || parseFnJson(r.text)?.ok !== true) throw new WinError('SESSION_ACTION_FAILED');
  return { ok: true, sessionId, action };
}
