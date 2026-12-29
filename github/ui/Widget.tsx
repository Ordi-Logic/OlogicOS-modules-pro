import { useTranslation } from 'react-i18next';
import { Button, StatusDot, useInstances, useOpenWorkspace, type WidgetProps } from '@ologicos/sdk';
import { FAILED, MODULE, useSnapshot } from './useGithub';

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:github');
  const { data = [] } = useInstances(MODULE);
  const inst = data.find((i) => i.id === instanceId);
  const { snapshot: s, status } = useSnapshot(instanceId);
  const open = useOpenWorkspace();
  const failing = (s?.repos ?? []).flatMap((r) => (r.runs ?? []).filter((x) => FAILED.has(x.conclusion ?? '')).map((x) => ({ key: `${r.fullName}-${x.id}`, repo: r.fullName, name: x.name })));
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="gh-widget">
      <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium">{inst?.name ?? '—'}</span><StatusDot status={status} /></div>
      {status === 'down' ? <p className="text-sm text-hud-danger">{t('widget.offline')}</p> : (
        <div className="flex flex-wrap gap-3 text-sm">
          <span className={s?.counts.ciFailing ? 'text-hud-danger' : 'text-hud-ok'}>{t('widget.ci', { count: s?.counts.ciFailing ?? 0 })}</span>
          <span className="text-hud-primary">{t('widget.pulls', { count: s?.counts.pulls ?? 0 })}</span>
          <span className={s?.counts.alerts ? 'text-hud-warn' : 'text-hud-muted'}>{t('widget.alerts', { count: s?.counts.alerts ?? 0 })}</span>
        </div>)}
      <ul className="min-h-0 flex-1 overflow-auto text-xs">
        {failing.slice(0, 5).map((f) => <li key={f.key} className="flex justify-between gap-2 border-t border-hud-border/50 py-1 first:border-0"><span className="truncate">{f.repo}</span><span className="truncate text-hud-danger">{f.name}</span></li>)}
      </ul>
      <Button onClick={() => open(MODULE, { instanceId })}>{t('widget.open')}</Button>
    </div>
  );
}

function Row({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation('mod:github');
  const { snapshot: s, status } = useSnapshot(id);
  return (
    <li className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0" data-testid="gh-row">
      <span className="truncate text-sm">{name}</span>
      <span className="flex items-center gap-3 text-xs tabular-nums text-hud-muted"><span>{s ? `${t('widget.ci', { count: s.counts.ciFailing })} · ${t('widget.pulls', { count: s.counts.pulls })}` : '—'}</span><StatusDot status={status} label={false} /></span>
    </li>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:github');
  const { data = [] } = useInstances(MODULE);
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  return (
    <div className="flex h-full flex-col p-3">
      {list.length === 0 ? <p className="text-sm text-hud-muted">{t('empty')}</p> : <ul className="hud-instance-list min-h-0 flex-1 overflow-auto">{list.map((i) => <Row key={i.id} id={i.id} name={i.name} />)}</ul>}
    </div>
  );
}

export default function Widget({ instanceId, instanceIds, mode }: WidgetProps) {
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
