import { useCallback, useEffect, useState } from 'react';
import { apiFetch, useModuleEvents } from '@ologicos/sdk';

export const API = '/api/modules/security-shield';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low'];
export const TONE: Record<Severity, string> = { critical: 'text-hud-danger', high: 'text-hud-danger', medium: 'text-hud-warn', low: 'text-hud-muted' };

export interface Summary { score: number | null; counts: Record<Severity, number>; paths: number; degraded: boolean; builtAt: string | null; sources: { moduleId: string; instanceId: string; name: string; ok: boolean; checkedAt: string | null; blind: 'port-forwards'[] }[] }
export interface Finding { id: string; kind: string; severity: Severity; moduleId: string; instanceId: string; source: string; host: string | null; data: Record<string, string | number | boolean>; stale: boolean; fixable: boolean; exposed?: boolean }
export interface Accepted { ruleId: string; scope: 'host' | 'port'; by: string; at: string; finding: Finding }
export interface AttackPath { id: string; entry: { type: 'wan-rule' | 'nat' | 'published'; label: string; port: number | null }; host: { name: string; ips: string[] }; confirmed: boolean; severity: Severity | null; findings: Finding[] }
export interface Preview { finding: Finding; tool: string; args: Record<string, unknown>; effect: string; ok: boolean; message: string | null }
export interface Run { findingId: string; status: 'running' | 'fixed' | 'unverified' | 'failed' | 'starting'; tool?: string }

export const scoreTone = (s: number | null) => (s === null ? 'text-hud-muted' : s >= 80 ? 'text-hud-ok' : s >= 50 ? 'text-hud-warn' : 'text-hud-danger');

/** Charge une ressource du module et la relit à chaque collecte ou fin de correction. */
export function useShield<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData(await apiFetch<T>(`${API}${path}`)); setError(null); } catch (e) { setError((e as Error).message || 'error'); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  useModuleEvents('security-shield', undefined, (e) => { if (e.type === 'security-shield.scanned' || e.type === 'security-shield.fix-finished') void load(); });
  return { data, error, reload: load };
}
