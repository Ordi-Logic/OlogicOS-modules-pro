import { useCallback } from 'react';
import { apiFetch, ApiError, useLiveData, useModuleEvents } from '@ologicos/sdk';

export const base = (id: string) => `/api/modules/ups/instances/${id}`;
export const codeOf = (e: unknown) => (e instanceof ApiError ? e.message : 'error');

export type Kind = 'linux' | 'windows' | 'truenas' | 'proxmox-node' | 'proxmox-guest';
export const KIND_MODULE: Record<Kind, string> = { linux: 'linux-host-monitor', windows: 'windows', truenas: 'truenas', 'proxmox-node': 'proxmox-ve', 'proxmox-guest': 'proxmox-ve' };
export interface Target { id?: string; kind: Kind; instanceId: string; label: string; confirmName?: string; node?: string; guestType?: 'qemu' | 'lxc'; vmid?: number; ip?: string; scannerInstanceId?: string }
export interface Step { id?: string; timeoutSec: number; targets: Target[] }
export interface Plan {
  armed: boolean;
  armedBy: { username: string | null } | null;
  triggers: { onBatterySec: number | null; runtimeBelowSec: number | null; chargeBelow: number | null; lowBattery: boolean };
  wake: { enabled: boolean; minCharge: number; stableSec: number };
  steps: Step[];
}
export interface Reading { onBattery: boolean; lowBattery: boolean; replaceBattery: boolean; charge: number | null; runtimeSec: number | null; load: number | null; model: string | null }
export interface Run { runId: string; startedAt: string; reason: string; simulate: boolean; phase: 'shutting' | 'waiting' | 'waking' | 'done' | 'aborted'; log: { at: string; what: string; target?: string; error?: string; reason?: string }[] }
export interface Status { reading: Reading | null; readAt: number | null; error: string | null; lost: boolean; onBattery: boolean | null; run: Run | null; samples: { charge: number | null; load: number | null }[] }

export const isActive = (run: Run | null | undefined) => !!run && ['shutting', 'waiting', 'waking'].includes(run.phase);

export function useStatus(id: string | null) {
  const fetcher = useCallback((signal: AbortSignal) => apiFetch<Status>(`${base(id ?? '')}/status`, { signal }), [id]);
  const live = useLiveData<Status>(id ? fetcher : null, { key: `ups:${id}`, everyMs: 5000 });
  useModuleEvents('ups', id ?? undefined, () => live.invalidate());
  return live;
}

export type Tone = 'ok' | 'warn' | 'down' | 'unknown';
export function toneOf(s: Status | undefined): Tone {
  if (!s) return 'unknown';
  if (s.lost) return 'down';
  if (s.onBattery) return 'warn';
  return s.reading ? 'ok' : 'unknown';
}
export const toneText: Record<Tone, string> = { ok: 'text-hud-ok', warn: 'text-hud-warn', down: 'text-hud-danger', unknown: 'text-hud-muted' };
export const minutes = (sec: number | null | undefined) => (sec === null || sec === undefined ? null : Math.round(sec / 60));
