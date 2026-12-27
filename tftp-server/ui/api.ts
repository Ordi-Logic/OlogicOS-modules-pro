import { apiFetch, ApiError, useLiveData, useReportStale } from '@ologicos/sdk';

export const base = '/api/modules/tftp-server';

export interface ServerStatus {
  instanceId: string; name: string; node: string | null; state: 'ok' | 'degraded' | 'down' | 'unknown'; issues: string[]; errors: string[];
  port: number | null; bindAddress: string | null; source: string | null; rootPath: string; readOnly: boolean; serverIp: string | null;
  sourceState: string; sourceAccess: 'read' | 'write' | null; listening: boolean; listenCode: string | null; transfers: number;
}
export interface Totals { transfers: number; reads: number; writes: number; errors: number; denied: number; readBytes: number; writeBytes: number; peak: number }
export interface Stats { range: string; stepMs: number; totals: Totals; series: { t: number; transfers: number; readBytes: number; writeBytes: number; errors: number }[] }
export interface TransferLog { ts: string; ip?: string; op: 'read' | 'write'; file: string; ok: boolean; code?: string | null; bytes?: number; ms?: number; node: string }
export interface TemplateFile { path: string; kind: 'download' | 'generated' | 'user'; source?: string }
export interface Template { id: string; boot: { bios?: string; uefi64?: string; arm64?: string; ipxeScript?: string }; files: TemplateFile[] }
export interface DeployResult { template: string; files: { path: string; status: 'written' | 'exists' | 'hash_mismatch' | 'error'; size?: number; sha256?: string; code?: string }[]; missing: string[] }
export interface DhcpHints {
  serverIp: string | null; ipv6Unsupported: boolean; port: number; options: { code: number; name: string; value: string }[];
  bootfiles: { bios: string | null; uefi64: string | null; arm64: string | null; ipxeScript: string | null };
  firewall: { udp: number[]; ephemeral: boolean }; notes: string[]; httpBase: string | null;
  snippets: Record<'isc' | 'dnsmasq' | 'windows' | 'opnsense' | 'pfsense' | 'mikrotik', string>;
}

export const errCode = (e: unknown) => (e instanceof ApiError ? e.message : 'FAILED');

/** GET périodique d'une route du module, en pause hors écran. `path` null = inactif ; `refreshMs` 0 = une seule lecture. */
export function usePolled<T>(path: string | null, refreshMs = 10_000) {
  const { data, error, reload, updatedAt, stale } = useLiveData<T>(path ? (signal) => apiFetch<T>(path, { signal }) : null, { key: path ?? '', everyMs: refreshMs });
  useReportStale(stale, updatedAt);
  return { data: data ?? null, error: error ? errCode(error) : null, reload };
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MiB` : `${(n / 1073741824).toFixed(2)} GiB`);
