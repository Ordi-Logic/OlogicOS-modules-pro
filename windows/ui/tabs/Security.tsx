import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import InventoryBar from '../components/InventoryBar';
import { useInventory, type Posture } from '../useWindows';

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded border border-hud-border p-3 text-sm"><h4 className="mb-2 text-hud-primary">{title}</h4>{children}</section>);

export default function Security({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:windows');
  const inv = useInventory<Posture>(instanceId, 'security', canAct);
  const p = inv.data;
  const date = (v: string | null) => (v ? new Date(v).toLocaleString(i18n.language) : '—');
  const state = (ok: boolean, yes: string, no: string) => <span className={ok ? 'text-hud-ok' : 'text-hud-danger'}>{ok ? yes : no}</span>;
  const unknown = <p className="text-hud-muted">{t('security.unknown')}</p>;
  const counts = (label: string, rows: { name: string; count: number }[]) => rows.length > 0 && (
    <div className="mt-2"><p className="text-xs text-hud-muted">{label}</p><ul>{rows.map((r) => <li key={r.name} className="flex justify-between gap-2"><span className="truncate">{r.name}</span><span className="tabular-nums">{r.count}</span></li>)}</ul></div>);

  return (
    <div className="flex flex-col gap-3" data-testid="win-security">
      <InventoryBar checkedAt={inv.view?.checkedAt ?? null} error={inv.error} busy={inv.busy} canAct={canAct} onRefresh={() => void inv.refresh()} />
      {p && <div className="grid gap-3 md:grid-cols-2">
        <Card title={t('security.defender')}>{p.defender ? <>
          <p>{t('security.realTime')} : {state(p.defender.enabled && p.defender.realTime, t('security.on'), t('security.off'))}</p>
          <p>{t('security.signatures', { days: p.defender.signatureAgeDays ?? '—' })}</p>
          <p className="text-xs text-hud-muted">{t('security.quickScan', { date: date(p.defender.lastQuickScan) })}</p>
          <p className="text-xs text-hud-muted">{t('security.fullScan', { date: date(p.defender.lastFullScan) })}</p></> : unknown}</Card>
        <Card title={t('security.firewall')}>{p.firewall ? p.firewall.map((f) => <p key={f.name}>{f.name} : {state(f.enabled, t('security.on'), t('security.off'))}</p>) : unknown}</Card>
        <Card title={t('security.bitlocker')}>{p.bitlocker ? p.bitlocker.map((v) => <p key={v.mount}>{v.mount} : {state(v.protected, t('security.protected'), t('security.unprotected'))}</p>) : unknown}</Card>
        <Card title={t('security.admins')}>{p.admins ? <ul>{p.admins.map((a) => <li key={a.name ?? ''}>{a.name} <span className="text-xs text-hud-muted">{a.source}</span></li>)}</ul> : unknown}</Card>
        <Card title={t('security.logons')}>{p.failedLogons ? <>
          <p className="text-lg tabular-nums" data-testid="win-logons">{p.failedLogons.capped ? t('security.capped', { total: p.failedLogons.total }) : p.failedLogons.total}</p>
          {counts(t('security.accounts'), p.failedLogons.accounts)}{counts(t('security.addresses'), p.failedLogons.addresses)}</> : unknown}</Card>
      </div>}
    </div>
  );
}
