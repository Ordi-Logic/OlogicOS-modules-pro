import { useTranslation } from 'react-i18next';
import { Meter, StatusDot, useInstances, type WidgetProps } from '@ologicos/sdk';
import { statusText, useSnapshot } from './useVmware';

function Single({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const { data = [] } = useInstances('vmware-esxi');
  const { snapshot: s, status } = useSnapshot(instanceId);
  const tot = s?.totals;
  return (
    <div className="flex h-full flex-col gap-2 p-3" data-testid="vmware-widget">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{data.find((i) => i.id === instanceId)?.name ?? '—'}</span>
        <StatusDot status={status} />
      </div>
      <p className="text-xs text-hud-muted">{s?.product?.version ?? '—'} · {t('widget.hosts', { online: tot?.hostsOnline ?? 0, total: tot?.hostsTotal ?? 0 })}</p>
      <p className={`text-2xl tabular-nums ${statusText[status]}`}>
        {tot ? tot.vmsRunning : '—'}<span className="ml-1 text-sm text-hud-muted">{t('widget.running')}</span>
        <span className="mx-2 text-hud-muted">/</span>{tot ? tot.vmsStopped : '—'}<span className="ml-1 text-sm text-hud-muted">{t('widget.stopped')}</span>
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Meter value={tot?.cpuPct ?? null} label={t('stats.cpu')} />
        <Meter value={tot?.memPct ?? null} label={t('stats.mem')} />
      </div>
      {s?.alerts?.length ? <p role="alert" className="text-xs text-hud-warn">{t('widget.alerts', { count: s.alerts.length })}</p> : null}
    </div>
  );
}

function Row({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const { snapshot: s, status } = useSnapshot(id);
  return (
    <li className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1.5 first:border-0">
      <span className="truncate text-sm">{name}</span>
      <span className="flex items-center gap-3 text-xs tabular-nums text-hud-muted">
        <span>{s?.totals ? `${s.totals.vmsRunning}/${s.totals.vmsRunning + s.totals.vmsStopped}` : '—'}</span>
        <span>{t('stats.cpu')} {s?.totals?.cpuPct ?? '—'} %</span>
        {s?.alerts?.length ? <span className="text-hud-warn">{t('widget.alerts', { count: s.alerts.length })}</span> : null}
        <StatusDot status={status} label={false} />
      </span>
    </li>
  );
}

function Aggregate({ ids }: { ids?: string[] }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const { data = [] } = useInstances('vmware-esxi');
  const list = data.filter((i) => i.enabled && (!ids || ids.includes(i.id)));
  return (
    <div className="flex h-full flex-col p-3">
      <p className="mb-1 text-xs text-hud-muted">{t('widget.summary', { count: list.length, down: list.filter((i) => i.status === 'down').length })}</p>
      {list.length === 0 ? <p className="text-sm text-hud-muted">{t('empty')}</p> : <ul className="hud-instance-list min-h-0 flex-1 overflow-auto">{list.map((i) => <Row key={i.id} id={i.id} name={i.name} />)}</ul>}
    </div>
  );
}

export default function Widget({ instanceId, instanceIds, mode }: WidgetProps) {
  return mode === 'single' && instanceId ? <Single instanceId={instanceId} /> : <Aggregate ids={instanceIds} />;
}
