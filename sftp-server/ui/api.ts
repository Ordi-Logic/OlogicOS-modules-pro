import { apiFetch, ApiError, useLiveData, useReportStale } from '@ologicos/sdk';

export const base = '/api/modules/sftp-server';

export interface MountState { name: string; state: string; access: string; userFolder?: boolean }
export interface ServerStatus {
  instanceId: string; name: string; node: string | null; state: 'ok' | 'degraded' | 'down' | 'unknown'; issues: string[]; errors: string[];
  port: number | null; bindAddress: string | null; authMode: 'users' | 'ologicos' | null; allowedMethods: 'both' | 'password' | 'publickey' | null;
  hostKey: { fingerprint: string; source: 'generated' | 'vault' } | null;
  listening: boolean; listenCode: string | null; mounts: MountState[]; connections: number;
}
export interface Totals { connections: number; authOk: number; authFail: number; guest: number; readBytes: number; writeBytes: number; ops: number; peak: number }
export interface Stats { range: string; stepMs: number; totals: Totals; series: { t: number; connections: number; readBytes: number; writeBytes: number; authFail: number }[] }
export interface AuthLog { ts: string; ip?: string; user: string | null; ok: boolean; method?: 'password' | 'publickey'; locked: boolean; reason?: string | null; node: string }
export interface AccountInfo { name: string; password: boolean; keys: { fingerprint: string | null; comment: string }[] }
export interface Mount { name: string; source: string; rootPath: string; access: 'none' | 'read' | 'write'; users: string[]; userFolder?: boolean }

export const errCode = (e: unknown) => (e instanceof ApiError ? e.message : 'FAILED');

/** GET périodique d'une route du module, en pause hors écran. `path` null = inactif ; `refreshMs` 0 = une seule lecture. */
export function usePolled<T>(path: string | null, refreshMs = 10_000) {
  const { data, error, reload, updatedAt, stale } = useLiveData<T>(path ? (signal) => apiFetch<T>(path, { signal }) : null, { key: path ?? '', everyMs: refreshMs });
  useReportStale(stale, updatedAt);
  return { data: data ?? null, error: error ? errCode(error) : null, reload };
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MiB` : `${(n / 1073741824).toFixed(2)} GiB`);
