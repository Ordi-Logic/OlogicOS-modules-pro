import { useCallback } from 'react';
import type { TFunction } from 'i18next';
import { apiFetch, useModuleSnapshot, type InstanceStatus } from '@ologicos/sdk';

export const MODULE = 'github';
export const base = (id: string) => `/api/modules/${MODULE}/instances/${id}`;
export const repoUrl = (id: string, fullName: string) => `${base(id)}/repos/${fullName.split('/').map(encodeURIComponent).join('/')}`;

export interface Run { id: number; workflowId: number; name: string; branch: string; event: string; status: string; conclusion: string | null; createdAt: string; url: string | null }
export interface Pull { number: number; title: string; author: string; draft: boolean; head: string; base: string; reviewers: number; createdAt: string; url: string | null }
export interface Issue { number: number; title: string; author: string; labels: string[]; createdAt: string; url: string | null }
export interface Release { id: number; tag: string; name: string | null; prerelease: boolean; publishedAt: string | null; url: string | null }
export interface Alert { number: number; severity: string | null; summary: string | null; subject: string | null; createdAt: string; url: string | null }
export type AlertKind = 'dependabot' | 'code' | 'secret';
export const ALERT_KINDS: AlertKind[] = ['dependabot', 'code', 'secret'];
export interface Repo {
  fullName: string; owner: string; name: string; private: boolean; archived: boolean; fork: boolean; defaultBranch: string; description: string | null;
  language: string | null; stars: number; pushedAt: string | null; url: string | null; canAdmin: boolean; canPush: boolean; collectedAt: string | null; error: string | null;
  runs: Run[] | null; pulls: Pull[] | null; issues: Issue[] | null; releases: Release[] | null; alerts: Record<AlertKind, Alert[] | null> | null;
}
export interface Snapshot {
  ts: string; status: InstanceStatus; error?: string; repos: Repo[]; truncated: boolean; missing: string[];
  counts: { repos: number; collected: number; ciFailing: number; pulls: number; issues: number; alerts: number };
  quota: { remaining: number | null; resetAt: string | null } | null; token: { expiresOn: string } | null;
}

export const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

/** Dernier snapshot, rechargé (throttle 2 s) à chaque événement de l'instance. */
export function useSnapshot(instanceId: string | undefined) {
  const fetch = useCallback(async (signal: AbortSignal) => {
    const l = await apiFetch<{ snapshot: Snapshot | null }>(`${base(instanceId!)}/latest`, { signal });
    return { snapshot: l.snapshot };
  }, [instanceId]);
  const { data, error: failure, reload } = useModuleSnapshot({ moduleId: MODULE, instanceId, fetch, throttleMs: 2000 });
  const refresh = useCallback(async () => {
    if (!instanceId) return;
    await apiFetch(`${base(instanceId)}/refresh`, { method: 'POST', json: {} }).catch(() => undefined);
    await reload();
  }, [instanceId, reload]);
  const snapshot = data?.snapshot ?? null;
  return { snapshot, error: failure !== null, reload, refresh, status: (snapshot?.status ?? 'unknown') as InstanceStatus };
}

export const send = <T,>(url: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', json?: unknown) => apiFetch<T>(url, { method, ...(method === 'DELETE' ? {} : { json: json ?? {} }) });
export const errText = (t: TFunction, code: string | null | undefined) => (code ? t(`errors.${code}`, { defaultValue: code }) : '');
export const fmtDate = (v: string | null | undefined, lang: string) => (v ? new Date(v).toLocaleDateString(lang) : '—');
