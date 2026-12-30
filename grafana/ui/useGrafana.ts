import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, useAction, useLiveData, useModuleSnapshot, type InstanceStatus } from '@ologicos/sdk';

export const MODULE = 'grafana';
export const base = (id: string) => `/api/modules/${MODULE}/instances/${id}`;

export interface Datasource { uid: string; name: string; type: string; url: string; database: string | null; isDefault: boolean; readOnly: boolean; health?: string }
export interface Alert { fingerprint: string; name: string; severity: string | null; folder: string | null; startsAt: string | null; summary: string | null; labels: Record<string, string> }
export interface Snapshot {
  ts: string; status: InstanceStatus; error?: string; adminConfigured: boolean; version?: string | null; database?: string | null; org?: string | null;
  datasources: Datasource[]; alerts: Alert[]; unavailable: { section: string; code: string }[];
  counts: { datasources?: number | null; unhealthy?: number | null; dashboards?: number | null; firing?: number | null };
}

export function useSnapshot(instanceId: string) {
  const fetch = useCallback((signal: AbortSignal) => apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId)}/latest`, { signal }), [instanceId]);
  const { data, error, reload } = useModuleSnapshot({ moduleId: MODULE, instanceId, fetch, events: 'grafana.metrics' });
  const snapshot = data?.snapshot ?? null;
  return { snapshot, error, reload, status: (snapshot?.status ?? 'unknown') as InstanceStatus };
}

/** Lecture d'une liste : `key` = champ de la réponse. */
export function useList<T>(instanceId: string, path: string, key: string, everyMs = 0) {
  const url = `${base(instanceId)}${path}`;
  const { data, error, reload } = useLiveData((signal) => apiFetch<Record<string, T[]>>(url, { signal }), { key: url, everyMs });
  return { items: data?.[key] ?? [], loading: data === undefined && !error, error: error ? (error as Error).message : null, reload };
}

export const useErrText = () => {
  const { t } = useTranslation('mod:grafana');
  return (code: string | null | undefined) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');
};

/** Écriture : notifie, puis recharge. Rend `undefined` en cas d'échec. */
export function useSend(instanceId: string, after?: () => unknown) {
  const { run, busy, error } = useAction();
  const send = useCallback(async <T,>(method: string, path: string, json?: unknown): Promise<T | undefined> => {
    const r = await run(() => apiFetch<T>(`${base(instanceId)}${path}`, { method, ...(method === 'GET' ? {} : { json: json ?? {} }) }), { success: method !== 'GET' });
    if (r !== undefined && method !== 'GET') void after?.();
    return r;
  }, [instanceId, run, after]);
  return { send, busy, error };
}

export function download(name: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 80) || 'grafana'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export const statusText: Record<InstanceStatus, string> = { ok: 'text-hud-ok', degraded: 'text-hud-warn', down: 'text-hud-danger', unknown: 'text-hud-muted' };
export const healthText: Record<string, string> = { ok: 'text-hud-ok', error: 'text-hud-danger', unsupported: 'text-hud-muted', unknown: 'text-hud-muted' };
