import { useTranslation } from 'react-i18next';
import { StatusDot, useInstances, type WidgetProps } from '@ologicos/sdk';
import { statusText, useErrText, useSnapshot } from './useGrafana';

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:grafana');
  const errText = useErrText();
  const { data = [] } = useInstances('grafana');
  const { snapshot: s, status } = useSnapshot(instanceId);
  const failing = s?.datasources.filter((d) => d.health === 'error') ?? [];
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="grafana-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{data.find((i) => i.id === instanceId)?.name ?? '—'}</span>
        <span className="flex items-center gap-2"><span className="text-xs text-hud-muted">{s?.version}</span><StatusDot status={status} /></span>
      </div>
      <p className={`text-sm ${statusText[status]}`}>
        {!s ? '—' : s.status === 'down' ? errText(s.error) : t('widget.summary', { firing: s.counts.firing ?? '—', unhealthy: s.counts.unhealthy ?? '—' })}
      </p>
      <ul className="min-h-0 flex-1 overflow-auto text-xs">
        {s?.alerts.slice(0, 5).map((a) => <li key={a.fingerprint} className="truncate text-hud-warn">{a.name}</li>)}
        {failing.slice(0, 5).map((d) => <li key={d.uid} className="truncate text-hud-danger">{d.name}</li>)}
      </ul>
    </div>
  );
}

function Line({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation('mod:grafana');
  const { snapshot: s, status } = useSnapshot(id);
  return (
    <li className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
      <span className="truncate text-sm">{name}</span>
      <span className="flex items-center gap-3 text-xs tabular-nums text-hud-muted">
        <span>{s && s.status !== 'down' ? t('widget.firing', { count: s.counts.firing ?? 0 }) : '—'}</span>
        <StatusDot status={status} label={false} />
      </span>
    </li>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:grafana');
  const { data = [] } = useInstances('grafana');
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  return (
    <div className="flex h-full flex-col p-3">
      {list.length === 0 ? <p className="text-sm text-hud-muted">{t('empty')}</p> : <ul className="hud-instance-list min-h-0 flex-1 overflow-auto">{list.map((i) => <Line key={i.id} id={i.id} name={i.name} />)}</ul>}
    </div>
  );
}

export default function Widget({ instanceId, instanceIds, mode }: WidgetProps) {
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
