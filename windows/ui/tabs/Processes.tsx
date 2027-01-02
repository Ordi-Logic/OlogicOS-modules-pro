import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass } from '@ologicos/sdk';
import ConfirmDialog from '../components/ConfirmDialog';
import { API, errText, post, useAction, type ProcessRow, type Session } from '../useWindows';

type Pending = { kind: 'stop'; proc: ProcessRow } | { kind: 'disconnect' | 'logoff'; session: Session };

export default function Processes({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:windows');
  const [procs, setProcs] = useState<ProcessRow[] | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [search, setSearch] = useState('');
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const act = useAction();

  const load = useCallback(() => {
    setLoadErr(null);
    const fail = (e: Error) => setLoadErr(e.message);
    return Promise.all([
      apiFetch<{ processes: ProcessRow[] }>(`${API}/${instanceId}/processes`).then((r) => setProcs(r.processes ?? []), fail),
      apiFetch<{ sessions: Session[] }>(`${API}/${instanceId}/sessions`).then((r) => setSessions(r.sessions ?? []), fail),
    ]);
  }, [instanceId]);
  useEffect(() => { void load(); }, [load]);
  const cancel = useCallback(() => setPending(null), []);
  const confirm = () => pending && void act.run(() => (pending.kind === 'stop'
    ? post(`${API}/${instanceId}/processes/${pending.proc.pid}/stop`, { name: pending.proc.name })
    : post(`${API}/${instanceId}/sessions/${pending.session.id}/${pending.kind}`)), { success: true })
    .then((r) => { if (r) { setPending(null); load(); } });
  const q = search.trim().toLowerCase();
  const shown = (procs ?? []).filter((p) => !q || `${p.name} ${p.user ?? ''} ${p.pid}`.toLowerCase().includes(q));
  const th = 'px-2 py-1 text-left text-xs font-normal text-hud-muted';

  return (
    <div className="flex flex-col gap-3" data-testid="win-processes">
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${inputClass} !w-48`} type="search" aria-label={t('procs.search')} placeholder={t('procs.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button className="ml-auto" onClick={load}>{t('refresh')}</Button>
      </div>
      {loadErr && <p role="alert" className="text-sm text-hud-danger">{errText(t, loadErr)}</p>}
      <h4 className="text-sm text-hud-primary">{t('procs.sessions')}</h4>
      {sessions === null ? !loadErr && <p className="text-sm text-hud-muted">{t('loading')}</p> : sessions.length === 0 ? <p className="text-sm text-hud-muted">{t('procs.noSession')}</p> : (
        <ul className="flex flex-col gap-1 text-sm">{sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 border-t border-hud-border/40 py-1" data-testid="win-session-row">
            <span>{s.user}</span><span className="text-xs text-hud-muted">{t('procs.session')} {s.id} · {s.remote ? t('procs.remote') : t('procs.console')}{s.since ? ` · ${t('procs.since')} ${new Date(s.since).toLocaleString(i18n.language)}` : ''}</span>
            <span className="ml-auto inline-flex gap-1">
              {(['disconnect', 'logoff'] as const).map((a) => <Button key={a} data-testid={`win-session-${a}`} disabled={!canAct} onClick={() => setPending({ kind: a, session: s })}>{t(`procs.${a}`)}</Button>)}
            </span>
          </li>))}</ul>)}
      <h4 className="text-sm text-hud-primary">{t('procs.title')}</h4>
      {procs === null ? !loadErr && <p className="text-sm text-hud-muted">{t('loading')}</p> : (
        <div className="overflow-auto"><table className="w-full text-sm">
          <thead><tr><th className={th}>{t('procs.name')}</th><th className={th}>{t('procs.pid')}</th><th className={th}>{t('procs.user')}</th><th className={th}>{t('procs.cpu')}</th><th className={th}>{t('procs.memory')}</th><th className={th} /></tr></thead>
          <tbody>{shown.map((p) => (
            <tr key={p.pid} className="border-t border-hud-border/40" data-testid="win-proc-row">
              <td className="px-2 py-1">{p.name}</td><td className="px-2 py-1 text-xs tabular-nums">{p.pid}</td><td className="px-2 py-1 text-xs text-hud-muted">{p.user ?? '—'}</td>
              <td className="px-2 py-1 text-xs tabular-nums">{p.cpuPct}</td><td className="px-2 py-1 text-xs tabular-nums">{p.memoryMb}</td>
              <td className="px-2 py-1 text-right">{p.protected ? <span className="text-xs text-hud-muted">{t('procs.protected')}</span>
                : <Button data-testid="win-proc-stop" disabled={!canAct} onClick={() => setPending({ kind: 'stop', proc: p })}>{t('procs.stop')}</Button>}</td>
            </tr>))}</tbody></table></div>)}
      {pending && <ConfirmDialog
        title={pending.kind === 'stop' ? t('procs.confirmStop', { name: pending.proc.name, pid: pending.proc.pid }) : t('procs.confirmSession', { action: t(`procs.${pending.kind}`), user: pending.session.user })}
        warning={pending.kind === 'stop' ? t('procs.stopWarn') : t(`procs.${pending.kind}Warn`)} confirmLabel={pending.kind === 'stop' ? t('procs.stop') : t(`procs.${pending.kind}`)}
        busy={act.busy} error={errText(t, act.error)} onCancel={cancel} onConfirm={confirm} />}
    </div>
  );
}
