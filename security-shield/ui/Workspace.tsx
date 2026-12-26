import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, HudPanel, Modal, apiFetch, useAuthRole, useOpenWorkspace } from '@ologicos/sdk';
import { API, SEVERITIES, TONE, scoreTone, useShield, type AttackPath, type Finding, type Preview, type Run, type Summary } from './useShield';
import Accepted from './Accepted';

const TABS = ['paths', 'findings', 'accepted', 'history'] as const;

export default function Workspace() {
  const { t, i18n } = useTranslation('mod:security-shield');
  const open = useOpenWorkspace();
  const canScan = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const summary = useShield<Summary>('/summary');
  const paths = useShield<{ paths: AttackPath[] }>('/paths');
  const findings = useShield<{ findings: Finding[] }>('/findings');
  const history = useShield<{ history: { ts: string; score: number | null }[] }>('/history');
  const runs = useShield<{ running: Run | null; last: Run | null }>('/runs');
  const [tab, setTab] = useState<(typeof TABS)[number]>('paths');
  const [scanning, setScanning] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [accepting, setAccepting] = useState<Finding | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const reload = () => Promise.all([summary.reload(), paths.reload(), findings.reload(), history.reload(), runs.reload()]);
  const attempt = async (fn: () => Promise<void>) => { setFailure(null); try { await fn(); } catch (e) { setFailure((e as Error).message || 'error'); } };
  const scan = () => attempt(async () => { setScanning(true); try { await apiFetch(`${API}/scan`, { method: 'POST' }); await reload(); } finally { setScanning(false); } });
  const ask = (f: Finding) => attempt(async () => setPreview(await apiFetch<Preview>(`${API}/findings/${f.id}/fix`)));
  const apply = () => attempt(async () => {
    const id = preview!.finding.id; setPreview(null);
    await apiFetch(`${API}/findings/${id}/fix`, { method: 'POST', json: { confirm: true } });
    await runs.reload();
  });

  const accept = (scope: 'host' | 'port') => attempt(async () => {
    const id = accepting!.id; setAccepting(null);
    await apiFetch(`${API}/findings/${id}/accept`, { method: 'POST', json: { scope } });
    await reload();
  });

  const running = runs.data?.running;
  const describe = (f: Finding) => t(`finding.${f.kind.replace('.', '_')}.title`, f.data as Record<string, unknown>);
  const row = (f: Finding) => (
    <li key={f.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-hud-border/50 py-2 last:border-0">
      <div className="min-w-0 flex-1">
        <p><span className={`mr-2 font-mono text-xs uppercase ${TONE[f.severity]}`}>{t(`severity.${f.severity}`)}</span>{describe(f)}</p>
        <p className="text-xs text-hud-muted">{[f.host, f.source].filter(Boolean).join(' · ')}{f.stale ? ` · ${t('stale')}` : ''}</p>
        <p className="text-xs text-hud-muted">{t(`finding.${f.kind.replace('.', '_')}.advice`)}</p>
        {f.exposed && <p className="text-xs text-hud-danger">{t('accept.exposed')}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        <Button onClick={() => open(f.moduleId, { instanceId: f.instanceId })}>{t('openSource')}</Button>
        {isAdmin && !f.exposed && <Button onClick={() => setAccepting(f)}>{t('accept.button')}</Button>}
        {f.fixable && <Button variant="primary" disabled={!!running} onClick={() => ask(f)}>{t('fix.button')}</Button>}
      </div>
    </li>
  );

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-sm text-hud-text">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <span className={`font-mono text-5xl ${scoreTone(summary.data?.score ?? null)}`}>{summary.data?.score ?? '—'}</span>
          <div>
            <p className="font-medium">{t('score.label')}</p>
            <p className="text-xs text-hud-muted">{summary.data?.score == null ? t('score.none') : t('score.help')}</p>
            {summary.data && <p className="text-xs">{SEVERITIES.map((s) => <span key={s} className={`mr-3 ${summary.data!.counts[s] ? TONE[s] : 'text-hud-muted'}`}>{summary.data!.counts[s]} {t(`severity.${s}`)}</span>)}</p>}
          </div>
        </div>
        {canScan && <Button onClick={scan} disabled={scanning}>{t(scanning ? 'scanning' : 'scan')}</Button>}
      </header>

      {summary.error && <p className="text-hud-danger" role="alert">{t('loadError')}</p>}
      {failure && <p className="text-hud-danger" role="alert">{t(`errors.${failure}`, t('errors.generic'))}</p>}
      {running && <p className="text-hud-warn" role="status">{t('fix.running')}</p>}
      {!running && runs.data?.last && <p className={runs.data.last.status === 'fixed' ? 'text-hud-ok' : 'text-hud-warn'} role="status">{t(`fix.result.${runs.data.last.status}`)}</p>}
      {summary.data?.sources.flatMap((s) => (s.blind ?? []).map((b) => <p key={`${s.instanceId}:${b}`} className="text-hud-warn">{t(`blind.${b}`, { name: s.name })}</p>))}
      {summary.data?.degraded && <p className="text-hud-warn">{t('degraded')} {summary.data.sources.filter((s) => !s.ok).map((s) => s.name).join(', ')}</p>}

      <nav className="flex gap-2" role="tablist">
        {TABS.filter((id) => id !== 'accepted' || isAdmin).map((id) => <Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'ghost'} onClick={() => setTab(id)}>{t(`tabs.${id}`)}</Button>)}
      </nav>

      {tab === 'paths' && (paths.data?.paths.length ? paths.data.paths.map((p) => (
        <HudPanel key={p.id} collapsible defaultOpen={false} className="shrink-0" title={`${p.entry.label}${p.entry.port ? `:${p.entry.port}` : ''} → ${p.host.name}`}
          actions={<span className={`whitespace-nowrap font-mono text-xs uppercase ${p.severity ? TONE[p.severity] : 'text-hud-muted'}`}>{p.severity ? `${t(`severity.${p.severity}`)} · ${p.findings.length}` : t('path.noIssue')}</span>}>
          <p className={p.confirmed ? 'text-hud-danger' : 'text-hud-warn'}>{t(p.confirmed ? 'path.confirmed' : 'path.possible')} · {t(`path.${p.entry.type}`)}</p>
          {p.findings.length ? <ul>{p.findings.map(row)}</ul> : <p className="text-hud-muted">{t('path.clean')}</p>}
        </HudPanel>
      )) : <p className="text-hud-muted">{t('path.none')}</p>)}

      {tab === 'findings' && (findings.data?.findings.length ? <ul>{findings.data.findings.map(row)}</ul> : <p className="text-hud-muted">{t(summary.data?.score == null ? 'score.none' : 'noFinding')}</p>)}

      {tab === 'accepted' && isAdmin && <Accepted describe={describe} onChange={reload} />}

      {tab === 'history' && (history.data?.history.length ? (
        <ul className="font-mono text-xs">
          {[...history.data.history].reverse().map((h) => <li key={h.ts} className="flex justify-between border-b border-hud-border/50 py-1"><span>{new Date(h.ts).toLocaleString(i18n.language)}</span><span className={scoreTone(h.score)}>{h.score ?? '—'}</span></li>)}
        </ul>
      ) : <p className="text-hud-muted">{t('noHistory')}</p>)}

      {accepting && (
        <Modal title={t('accept.title')} onClose={() => setAccepting(null)}>
          <div className="flex flex-col gap-2 text-sm">
            <p>{describe(accepting)}</p>
            <p><span className="text-hud-muted">{t('fix.target')} </span>{[accepting.host, accepting.source].filter(Boolean).join(' · ')}</p>
            <p className="text-hud-warn">{t('accept.help')}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => setAccepting(null)}>{t('fix.cancel')}</Button>
              {accepting.kind === 'port.risky' && <Button onClick={() => accept('port')}>{t('accept.allHosts', { port: accepting.data.port })}</Button>}
              <Button variant="primary" onClick={() => accept('host')}>{t('accept.thisHost')}</Button>
            </div>
          </div>
        </Modal>
      )}

      {preview && (
        <Modal title={t('fix.title')} onClose={() => setPreview(null)}>
          <div className="flex flex-col gap-2 text-sm">
            <p>{describe(preview.finding)}</p>
            <p><span className="text-hud-muted">{t('fix.target')} </span>{[preview.finding.host, preview.finding.source].filter(Boolean).join(' · ')}</p>
            <p className="text-hud-warn">{t(`fix.effect.${preview.effect}`)}</p>
            <p className="break-all font-mono text-xs text-hud-muted">{preview.tool} {JSON.stringify(preview.args)}</p>
            {!preview.ok && <p className="text-hud-danger">{t('fix.refused')} {preview.message}</p>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setPreview(null)}>{t('fix.cancel')}</Button>
              <Button variant="primary" disabled={!preview.ok} onClick={apply}>{t('fix.confirm')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
