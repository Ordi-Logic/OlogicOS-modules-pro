import { useTranslation } from 'react-i18next';
import InventoryBar from '../components/InventoryBar';
import { useInventory, type Hardware } from '../useWindows';

export default function Health({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:windows');
  const inv = useInventory<Hardware>(instanceId, 'health', canAct);
  const h = inv.data;
  const th = 'px-2 py-1 text-left text-xs font-normal text-hud-muted';
  const unknown = <p className="text-sm text-hud-muted">{t('health.unknown')}</p>;

  return (
    <div className="flex flex-col gap-3" data-testid="win-health">
      <InventoryBar checkedAt={inv.view?.checkedAt ?? null} error={inv.error} busy={inv.busy} canAct={canAct} onRefresh={() => void inv.refresh()} />
      {h && <>
        <h4 className="text-sm text-hud-primary">{t('health.disks')}</h4>
        {!h.disks ? unknown : h.disks.length === 0 ? <p className="text-sm text-hud-muted">{t('health.noDisk')}</p> : (
          <div className="overflow-auto"><table className="w-full text-sm">
            <thead><tr><th className={th}>{t('health.disk')}</th><th className={th}>{t('health.state')}</th><th className={th}>{t('health.wear')}</th><th className={th}>{t('health.temperature')}</th><th className={th}>{t('health.errors')}</th></tr></thead>
            <tbody>{h.disks.map((d) => (
              <tr key={d.id ?? d.name} className="border-t border-hud-border/40" data-testid="win-disk-row">
                <td className="px-2 py-1">{d.name}<div className="text-xs text-hud-muted">{d.media} · {d.sizeGb ?? '—'} Go</div></td>
                <td className={`px-2 py-1 text-xs ${d.health === 'Healthy' ? 'text-hud-ok' : 'text-hud-danger'}`}>{d.health ? t(`health.s.${d.health}`, { defaultValue: d.health }) : '—'}</td>
                <td className="px-2 py-1 text-xs tabular-nums">{d.wearPct ?? '—'}</td><td className="px-2 py-1 text-xs tabular-nums">{d.temperatureC ?? '—'}</td>
                <td className="px-2 py-1 text-xs tabular-nums">{d.readErrors === null && d.writeErrors === null ? '—' : (d.readErrors ?? 0) + (d.writeErrors ?? 0)}</td>
              </tr>))}</tbody></table></div>)}
        <h4 className="text-sm text-hud-primary">{t('health.certificates')}</h4>
        {!h.certificates ? unknown : h.certificates.length === 0 ? <p className="text-sm text-hud-muted">{t('health.noCert')}</p> : (
          <div className="overflow-auto"><table className="w-full text-sm">
            <thead><tr><th className={th}>{t('health.subject')}</th><th className={th}>{t('health.issuer')}</th><th className={th}>{t('health.expires')}</th></tr></thead>
            <tbody>{h.certificates.map((c) => {
              const days = Math.floor((Date.parse(c.notAfter) - Date.now()) / 86_400_000);
              return (
                <tr key={c.thumbprint} className="border-t border-hud-border/40" data-testid="win-cert-row">
                  <td className="px-2 py-1">{c.subject}</td><td className="px-2 py-1 text-xs text-hud-muted">{c.issuer}</td>
                  <td className={`px-2 py-1 text-xs ${days < 0 ? 'text-hud-danger' : days < 30 ? 'text-hud-warn' : ''}`}>{new Date(c.notAfter).toLocaleDateString(i18n.language)} · {days < 0 ? t('health.expired') : t('health.daysLeft', { days })}</td>
                </tr>);
            })}</tbody></table></div>)}
      </>}
    </div>
  );
}
