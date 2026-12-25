import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, ApiError, useModuleEvents, type InstanceStatus } from '@ologicos/sdk';

export const MODULE = 'windows';
export const API = `/api/modules/${MODULE}`;
export const base = (id: string) => `${API}/instances/${id}`;

export interface Drive { drive: string; label: string | null; sizeGb: number; freeGb: number; usedPct: number; freePct: number }
export interface EventEntry { time: string | null; log: string | null; provider: string | null; id: number | null; level: number | null; recordId: number | null; message: string | null }
export interface Proc { name: string | null; pid: number | null; cpuPct: number; memoryMb: number }
export interface Snapshot {
  ts: string; status: InstanceStatus; error?: string; lastOkAt?: string | null; transport: 'winrm' | 'ssh';
  hostname: string | null; domain: string | null;
  os: { name: string | null; version: string | null; build: string | null; arch: string | null };
  uptimeSec: number | null; rebootPending: boolean;
  cpu: { usagePct: number | null; logical: number | null };
  memory: { totalMb: number; freeMb: number; usedPct: number | null };
  disks: Drive[]; alertServices?: string[]; events: EventEntry[]; processes: Proc[];
}
export interface Sample { ts: string; cpu: number | null; memory: number | null }
export interface Svc { name: string; displayName: string | null; state: string | null; startMode: string | null; account: string | null; monitored: boolean }

export interface Task { path: string; name: string; state: string | null; lastRun: string | null; nextRun: string | null; lastResult: number | null; failed: boolean }
export interface Posture {
  defender: { enabled: boolean; realTime: boolean; signatureAgeDays: number | null; lastQuickScan: string | null; lastFullScan: string | null } | null;
  firewall: { name: string; enabled: boolean }[] | null;
  bitlocker: { mount: string; type: string | null; protected: boolean }[] | null;
  admins: { name: string | null; source: string | null; type: string | null }[] | null;
  failedLogons: { total: number; capped: boolean; accounts: { name: string; count: number }[]; addresses: { name: string; count: number }[] } | null;
}
export interface ProcessRow { pid: number; name: string; user: string | null; sessionId: number; memoryMb: number; cpuPct: number; protected: boolean }
export interface Session { id: number; user: string | null; remote: boolean; since: string | null; processes: number }
export interface Hardware {
  disks: { id: string | null; name: string | null; media: string | null; health: string | null; sizeGb: number | null; wearPct: number | null; temperatureC: number | null; readErrors: number | null; writeErrors: number | null }[] | null;
  certificates: { thumbprint: string; subject: string | null; issuer: string | null; notAfter: string }[] | null;
}
export interface Vm { id: string; name: string; state: string | null; cpuPct: number | null; memoryMb: number | null; uptimeSec: number | null; checkpoints: number }
export interface VmList { available: boolean; vms: Vm[] }
export interface Inventory<T> { checkedAt: string | null; error: string | null; data: T | null; refreshing: boolean }
export interface PendingUpdate { title: string; kb: string[]; severity: string; sizeMb: number | null; downloaded: boolean; rebootRequired: boolean }
export interface InstallResult { installed: number; resultCode: number; rebootRequired: boolean }
export interface UpdatesState {
  checkedAt: string | null; updates: PendingUpdate[]; error: string | null; stale: boolean;
  lastInstall: (Partial<InstallResult> & { at: string; error: string | null }) | null;
  running: { kind: 'scan' | 'install' | 'reboot'; startedAt: string } | null;
}

const THROTTLE_MS = 2000;
const UPDATES_THROTTLE_MS = 15_000;
const UPDATES_POLL_MS = 5000;

/** Cache des mises à jour d'un hôte ; relu périodiquement tant qu'une opération est en cours côté serveur. */
export function useWindowsUpdates(instanceId: string | undefined) {
  const [data, setData] = useState<UpdatesState | null>(null);
  const current = useRef(instanceId);
  const last = useRef(0);
  current.current = instanceId;
  const reload = useCallback(async () => {
    if (!instanceId) return;
    last.current = Date.now();
    try {
      const r = await apiFetch<UpdatesState>(`${API}/${instanceId}/updates`);
      if (current.current === instanceId && Array.isArray(r?.updates)) setData(r);
    } catch { /* l'état précédent reste affiché */ }
  }, [instanceId]);
  useEffect(() => { setData(null); void reload(); }, [reload]);
  useModuleEvents(MODULE, instanceId, (e) => {
    if (e.type.startsWith(`${MODULE}.updates.`) || (e.type === `${MODULE}.metrics` && Date.now() - last.current >= UPDATES_THROTTLE_MS)) void reload();
  });
  const busy = !!data?.running;
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => void reload(), UPDATES_POLL_MS);
    return () => clearInterval(timer);
  }, [busy, reload]);
  return { data, reload };
}

/** Cache d'un inventaire. Jamais relevé et droit d'agir : l'hôte est interrogé à l'ouverture de l'onglet. */
export function useInventory<T>(instanceId: string, domain: string, canAct: boolean) {
  const [view, setView] = useState<Inventory<T> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `${API}/${instanceId}/${domain}`;
  const reload = useCallback(() => apiFetch<Inventory<T>>(url).then((v) => { setView(v); setError(null); return v; }, (e: unknown) => { setError(e instanceof ApiError ? e.message : 'error'); return null; }), [url]);
  const refresh = useCallback(async () => {
    setBusy(true); setError(null);
    try { setView(await post<Inventory<T>>(`${url}/refresh`)); } catch (e) { setError(e instanceof ApiError ? e.message : 'error'); } finally { setBusy(false); }
  }, [url]);
  const asked = useRef(false);
  useEffect(() => { void reload().then((v) => { if (v && !v.checkedAt && canAct && !asked.current) { asked.current = true; void refresh(); } }); }, [reload, refresh, canAct]);
  const last = useRef(0);
  useModuleEvents(MODULE, instanceId, (e) => {
    if (e.type === `${MODULE}.metrics` && Date.now() - last.current >= THROTTLE_MS) { last.current = Date.now(); void reload(); }
  });
  return { view, data: view?.data ?? null, error: error ?? view?.error ?? null, busy: busy || !!view?.refreshing, refresh, reload };
}

/** Dernier snapshot + historique, rechargés à chaque événement `windows.metrics`. */
export function useWindowsHost(instanceId: string | undefined) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  const last = useRef(0);

  const load = useCallback(async () => {
    if (!instanceId) return;
    last.current = Date.now();
    try {
      const [l, h] = await Promise.all([
        apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId)}/latest`),
        apiFetch<{ samples: Sample[] }>(`${base(instanceId)}/history?limit=120`),
      ]);
      if (!alive.current) return;
      setSnapshot(l.snapshot); setSamples(h.samples); setError(false);
    } catch { if (alive.current) setError(true); }
  }, [instanceId]);

  useEffect(() => {
    alive.current = true; setSnapshot(null); setSamples([]); setError(false);
    void load();
    return () => { alive.current = false; };
  }, [load]);
  useModuleEvents(MODULE, instanceId, (e) => {
    if (e.type === `${MODULE}.metrics` && Date.now() - last.current >= THROTTLE_MS) void load();
  });
  return { snapshot, samples, error, reload: load, status: (snapshot?.status ?? 'unknown') as InstanceStatus };
}

/** Exécute une action serveur ; expose l'état occupé et le code d'erreur (jamais de message brut). */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError(e instanceof ApiError ? e.message : 'error'); return undefined; } finally { setBusy(false); }
  }, []);
  const reset = useCallback(() => setError(null), []);
  return { run, reset, busy, error };
}
export const post = <T,>(url: string, json?: unknown) => apiFetch<T>(url, { method: 'POST', json: json ?? {} });

type T = TFunction<'mod:windows'>;
export const errText = (t: T, code: string | null) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');

export function fmtUptime(sec: number | null | undefined, t: T) {
  if (sec === null || sec === undefined) return '—';
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60);
  return d ? t('unit.uptimeD', { d, h }) : h ? t('unit.uptimeH', { h, m }) : t('unit.uptimeM', { m });
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* HTTP simple : pas d'API Clipboard */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { ta.remove(); }
}
