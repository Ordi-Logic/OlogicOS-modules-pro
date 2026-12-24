import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, ApiError, useModuleEvents, type InstanceStatus } from '@ologicos/sdk';

export const base = (id: string) => `/api/modules/vmware-esxi/instances/${id}`;
export const enc = encodeURIComponent;

export interface Host {
  id: string; name: string; model: string | null; version: string | null; connection: string; maintenance: boolean; cpuCores: number | null; cpuPct: number | null;
  memB: number | null; maxMemB: number | null; memPct: number | null; uptimeSec: number | null; sensorCount: number; health: { name: string; state: string }[]; vmCount: number;
}
export type VmStatus = 'running' | 'stopped' | 'suspended' | 'unknown';
export interface Vm {
  id: string; name: string; host: string; status: VmStatus; template: boolean; cpus: number | null; memMb: number | null; guestOs: string | null;
  cpuPct: number | null; memPct: number | null; uptimeSec: number | null; ip: string | null; tools: boolean;
}
export interface Datastore { id: string; name: string; type: string | null; accessible: boolean; totalB: number | null; freeB: number | null; usedB: number | null; pct: number | null; hosts: string[] }
export interface Task { id: string; op: string; entityName: string | null; user: string | null; state: string; progress: number | null; error: string | null; startedAt: string | null }
export interface Alert { kind: string; id: string; severity: 'warning' | 'critical'; pct?: number }
export interface Totals { hostsOnline: number; hostsTotal: number; vmsRunning: number; vmsStopped: number; vmsSuspended: number; cpuPct: number | null; memPct: number | null }
export interface Snapshot {
  ts: string; status: InstanceStatus; error?: string; product: { name: string | null; version: string | null; vcenter: boolean } | null; license: string | null;
  hosts: Host[]; vms: Vm[]; datastores: Datastore[]; tasks: Task[]; totals: Totals; alerts: Alert[];
}
export interface VmDetail {
  id: string; name: string; power: string; notes: string; cpus: number | null; memoryMiB: number | null;
  disks: { key: number; label: string | null; sizeGiB: number; file: string | null; thin: boolean }[];
  nics: { key: number; label: string | null; adapter: string; mac: string | null; network: string | null; connected: boolean }[];
  cdroms: { key: number; label: string | null; iso: string | null }[];
  snapshots: { id: string; name: string; description: string; createdAt: string | null; depth: number }[];
}
export interface HostConfig {
  host: string; name: string; maintenance: boolean;
  nics: { device: string; speedMb: number | null }[];
  vswitches: { name: string; mtu: number | null; uplinks: string[]; management: boolean }[];
  portgroups: { name: string; vlan: number | null; vswitch: string; management: boolean }[];
  services: { id: string; label: string; running: boolean; policy: string; protected: boolean }[];
  ntp: string[];
  autostart: { enabled: boolean; vms: { vm: string; name: string; enabled: boolean; order: number; delaySec: number }[] };
}
export interface CreateOptions { datastores: { id: string; name: string; freeB: number | null }[]; networks: string[]; guestIds: string[]; adapters: string[]; diskModes: string[] }

/** Dernier snapshot, rechargé à chaque événement `vmware-esxi.metrics` de l'instance. */
export function useSnapshot(instanceId: string | undefined) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const last = useRef(0);
  const current = useRef(instanceId);
  current.current = instanceId;

  const load = useCallback(async () => {
    if (!instanceId) return;
    last.current = Date.now();
    try {
      const r = await apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId)}/latest`);
      if (current.current === instanceId) { setSnapshot(r.snapshot); setError(false); }
    } catch { if (current.current === instanceId) setError(true); }
  }, [instanceId]);

  useEffect(() => { setSnapshot(null); setError(false); void load(); }, [load]);
  useModuleEvents('vmware-esxi', instanceId, (e) => {
    if (e.type === 'vmware-esxi.metrics' && Date.now() - last.current >= 2000) void load();
  });
  const refresh = useCallback(async () => {
    if (!instanceId) return;
    await apiFetch(`${base(instanceId)}/refresh`, { method: 'POST' }).catch(() => undefined);
    await load();
  }, [instanceId, load]);
  return { snapshot, error, reload: load, refresh, status: (snapshot?.status ?? 'unknown') as InstanceStatus };
}

export type TaskState = 'running' | 'ok' | 'error';

/**
 * Exécute une modification, puis suit la tâche vSphere retournée jusqu'à sa fin.
 * `error` est un code (jamais un message brut).
 */
export function useOperation(instanceId: string, onDone?: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [task, setTask] = useState<{ id: string; state: TaskState } | null>(null);
  const alive = useRef(true);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const follow = async (id: string) => {
    setTask({ id, state: 'running' });
    for (let failures = 0; alive.current && failures < 5;) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const r = await apiFetch<{ state: string; error: string | null }>(`${base(instanceId)}/tasks/${enc(id)}`);
        if (r.state === 'success' || r.state === 'error') {
          if (!alive.current) return;
          setTask({ id, state: r.state === 'success' ? 'ok' : 'error' });
          if (r.error) setError(r.error);
          done.current?.();
          return;
        }
      } catch { failures += 1; }
    }
  };

  const run = async <T extends { task?: string },>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null); setTask(null);
    try {
      const r = await fn();
      if (r?.task) void follow(r.task); else done.current?.();
      return r;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'error');
      return undefined;
    } finally { if (alive.current) setBusy(false); }
  };
  return { run, busy, error, task };
}

export const send = <T extends { task?: string }>(method: 'POST' | 'PUT' | 'DELETE', url: string, json?: unknown) =>
  apiFetch<T>(url, { method, ...(method === 'DELETE' ? {} : { json: json ?? {} }) });

export const statusText: Record<InstanceStatus, string> = { ok: 'text-hud-ok', degraded: 'text-hud-warn', down: 'text-hud-danger', unknown: 'text-hud-muted' };
export const vmText: Record<VmStatus, string> = { running: 'text-hud-ok', stopped: 'text-hud-muted', suspended: 'text-hud-warn', unknown: 'text-hud-muted' };

type T = TFunction<'mod:vmware-esxi'>;
export function fmtBytes(v: number | null | undefined, t: T): string {
  if (v === null || v === undefined) return '—';
  const u = ['b', 'kb', 'mb', 'gb', 'tb', 'pb'];
  let n = v; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i += 1; }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${t(`unit.${u[i]}`)}`;
}
export function fmtUptime(sec: number | null | undefined, t: T): string {
  if (!sec) return '—';
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d} ${t('unit.day')} ${h} ${t('unit.hour')}` : h > 0 ? `${h} ${t('unit.hour')} ${m} ${t('unit.min')}` : `${m} ${t('unit.min')}`;
}
export const errText = (t: T, code: string | null) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');
