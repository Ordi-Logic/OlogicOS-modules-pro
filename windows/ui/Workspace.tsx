import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InstancePicker, Meter, StatusDot, useAuthRole, useInstances, type WorkspaceProps } from '@ologicos/sdk';
import Services from './tabs/Services';
import Events from './tabs/Events';
import Performance from './tabs/Performance';
import Updates from './tabs/Updates';
import HyperV from './tabs/HyperV';
import Tasks from './tabs/Tasks';
import Health from './tabs/Health';
import Processes from './tabs/Processes';
import Security from './tabs/Security';
import ConfirmDialog from './components/ConfirmDialog';
import Offline from './components/Offline';
import { API, base, errText, fmtUptime, post, useAction, useInventory, useWindowsHost, useWindowsUpdates, type VmList } from './useWindows';

type Tab = 'services' | 'tasks' | 'security' | 'processes' | 'health' | 'updates' | 'events' | 'performance' | 'hyperv';
const TABS: Tab[] = ['services', 'tasks', 'security', 'processes', 'health', 'updates', 'events', 'performance'];

function Host({ instanceId, tab, setTab }: { instanceId: string; tab: Tab; setTab: (t: Tab) => void }) {
  const { t, i18n } = useTranslation('mod:windows');
  const { snapshot: s, samples, error, status, reload } = useWindowsHost(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const { data: instances = [] } = useInstances('windows');
  const name = instances.find((i) => i.id === instanceId)?.name ?? s?.hostname ?? instanceId;
  const updates = useWindowsUpdates(instanceId);
  // Lecture du cache seulement : l'onglet n'apparaît que si le rôle Hyper-V a été détecté.
  const hyperv = useInventory<VmList>(instanceId, 'hyperv', false);
  const tabs: Tab[] = hyperv.data?.available ? [...TABS, 'hyperv'] : TABS;
  const reboot = useAction();
  const [rebootAsk, setRebootAsk] = useState(false);
  const [rebootIn, setRebootIn] = useState<number | null>(null);
  const cancelReboot = useCallback(() => setRebootAsk(false), []);
  const doReboot = () => void reboot.run(() => post<{ delaySec: number }>(`${API}/${instanceId}/reboot`))
    .then((r) => { if (r) { setRebootAsk(false); setRebootIn(r.delaySec); } });
  const rebootButton = (testId: string, className = '') => isAdmin && (
    <Button className={className} data-testid={testId} disabled={reboot.busy || !!updates.data?.running} onClick={() => { setRebootIn(null); setRebootAsk(true); }}>{t('reboot.action')}</Button>);
  const refresh = useAction();
  const refreshNow = () => void refresh.run(() => post(`${base(instanceId)}/collect`)).then(() => reload());

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3" data-testid="win-header">
        <StatusDot status={status} />
        {s?.os && !s.error && <>
          <span className="rounded border border-hud-accent px-2 py-0.5 text-xs text-hud-primary" data-testid="win-os">{s.os.name ?? '—'}</span>
          <span className="text-xs text-hud-muted" data-testid="win-build">{t('header.build', { build: s.os.build ?? '—', arch: s.os.arch ?? '—' })}</span>
          <span className="text-xs text-hud-muted" data-testid="win-uptime">{t('header.uptime', { uptime: fmtUptime(s.uptimeSec, t) })}</span>
          <span className="text-xs text-hud-muted">{t(`transport.${s.transport}`)}</span></>}
        <Button className="ml-auto" data-testid="win-refresh" disabled={!canAct || refresh.busy} onClick={refreshNow}>{refresh.busy ? t('header.refreshing') : t('refresh')}</Button>
        {rebootButton('win-reboot')}
        {error && <p role="alert" className="w-full text-sm text-hud-danger">{t('loadError')}</p>}
        {refresh.error && <p role="alert" className="w-full text-sm text-hud-danger">{errText(t, refresh.error)}</p>}
      </div>
      {s?.rebootPending && !s.error && <div role="alert" data-testid="win-reboot-banner" className="flex items-center justify-between gap-2 rounded border border-hud-warn px-3 py-2 text-sm text-hud-warn">{t('header.rebootRequired')}{rebootButton('win-reboot-banner-action')}</div>}
      {rebootIn !== null && <p role="status" data-testid="win-reboot-requested" className="text-sm text-hud-ok">{t('reboot.requested', { seconds: rebootIn })}</p>}
      {rebootAsk && <ConfirmDialog title={t('reboot.confirmTitle', { name })} warning={t('reboot.confirmWarn')} confirmLabel={t('reboot.action')} busy={reboot.busy} error={errText(t, reboot.error)} onCancel={cancelReboot} onConfirm={doReboot} />}
      {s?.error && <Offline snapshot={s} lang={i18n.language} testId="win-offline" />}
      {!s?.os ? <p className="text-sm text-hud-muted">{s?.error ? '' : t('loading')}</p> : (
        <>
          {!s.error && <div className="grid gap-3 md:grid-cols-2" data-testid="win-resources">
            <Meter label={t('meters.cpu')} value={s.cpu.usagePct} />
            <Meter label={t('meters.ram')} value={s.memory.usedPct} display={t('meters.memory', { used: Math.round((s.memory.totalMb - s.memory.freeMb) / 102.4) / 10, total: Math.round(s.memory.totalMb / 102.4) / 10 })} />
            {s.disks.map((d) => (
              <Meter key={d.drive} label={d.label ? `${d.drive} ${d.label}` : d.drive} value={d.usedPct} display={t('meters.driveFree', { free: d.freeGb, size: d.sizeGb })} warn={85} />))}
          </div>}
          <div role="tablist" aria-label={t('title')} className="flex flex-wrap gap-1 border-b border-hud-border">
            {tabs.map((k) => (
              <button key={k} role="tab" type="button" id={`win-tab-${k}`} aria-selected={tab === k} aria-controls="win-panel-main"
                className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>
                {t(`tabs.${k}`)}
                {k === 'services' && s.alertServices?.length ? <span className="ml-1.5 text-xs tabular-nums text-hud-danger">{s.alertServices.length}</span> : null}
                {k === 'updates' && updates.data?.updates.length ? <span className="ml-1.5 text-xs tabular-nums text-hud-warn">{updates.data.updates.length}</span> : null}
                {k === 'events' && s.events.length ? <span className="ml-1.5 text-xs tabular-nums text-hud-warn">{s.events.length}</span> : null}
              </button>))}
          </div>
          <div id="win-panel-main" role="tabpanel" aria-labelledby={`win-tab-${tab}`} className="min-h-0 flex-1 overflow-auto">
            {tab === 'services' ? <Services instanceId={instanceId} canAct={canAct} onChanged={refreshNow} />
              : tab === 'tasks' ? <Tasks instanceId={instanceId} canAct={canAct} />
              : tab === 'security' ? <Security instanceId={instanceId} canAct={canAct} />
              : tab === 'processes' ? <Processes instanceId={instanceId} canAct={canAct} />
              : tab === 'health' ? <Health instanceId={instanceId} canAct={canAct} />
              : tab === 'hyperv' && hyperv.data?.available ? <HyperV instanceId={instanceId} canAct={canAct} inv={hyperv} />
              : tab === 'updates' ? <Updates instanceId={instanceId} name={name} data={updates.data} reload={updates.reload} canAct={canAct} isAdmin={isAdmin} />
              : tab === 'events' ? <Events events={s.events} />
              : <Performance samples={samples} processes={s.processes} />}
          </div>
        </>)}
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:windows');
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  const [tab, setTab] = useState<Tab>('services');
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 text-hud-text">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        <div className="w-60"><InstancePicker moduleId="windows" value={id} onChange={setId} /></div>
      </div>
      {id ? <Host key={id} instanceId={id} tab={tab} setTab={setTab} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
    </div>
  );
}
