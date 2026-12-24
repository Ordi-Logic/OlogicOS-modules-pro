import { useTranslation } from 'react-i18next';
import { HudPanel, Meter } from '@ologicos/sdk';
import { fmtBytes, fmtUptime, type Snapshot } from '../useVmware';

export default function Overview({ snapshot }: { snapshot: Snapshot }) {
  const { t } = useTranslation('mod:vmware-esxi');
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-hud-muted">{snapshot.product?.name} · {t('stats.license')} {snapshot.license ?? '—'}</p>
      {snapshot.alerts.length > 0 && (
        <ul role="alert" className="text-sm text-hud-warn">
          {snapshot.alerts.map((a) => <li key={`${a.kind}/${a.id}`} className={a.severity === 'critical' ? 'text-hud-danger' : ''}>{t(`alerts.${a.kind}`, { name: a.id, pct: a.pct })}</li>)}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {snapshot.hosts.map((h) => (
          <HudPanel key={h.id} title={h.name}>
            <div className="flex flex-col gap-2 p-3 text-sm">
              <p className={h.connection === 'connected' ? 'text-hud-ok' : 'text-hud-danger'}>{t(`connection.${h.connection}`, { defaultValue: h.connection })}{h.maintenance ? ` · ${t('stats.maintenance')}` : ''}</p>
              <p className="text-xs text-hud-muted">{h.model} · {h.version}</p>
              <Meter value={h.cpuPct} label={t('stats.cpu')} />
              <Meter value={h.memPct} label={t('stats.mem')} display={`${fmtBytes(h.memB, t)} / ${fmtBytes(h.maxMemB, t)}`} />
              <p className="text-xs text-hud-muted">{t('stats.uptime')} {fmtUptime(h.uptimeSec, t)} · {t('stats.vms', { count: h.vmCount })}</p>
              <p className={`text-xs ${h.health.length ? 'text-hud-warn' : 'text-hud-muted'}`}>{h.health.length ? h.health.map((s) => s.name).join(', ') : t('stats.sensorsOk', { count: h.sensorCount })}</p>
            </div>
          </HudPanel>
        ))}
      </div>
    </div>
  );
}
