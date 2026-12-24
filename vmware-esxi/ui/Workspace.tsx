import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InstancePicker, StatusDot, useAuthRole, useInstances, type WorkspaceProps } from '@ologicos/sdk';
import { errText, useSnapshot } from './useVmware';
import Overview from './tabs/Overview';
import Vms from './tabs/Vms';
import Storage from './tabs/Storage';
import Hosts from './tabs/Hosts';

const TABS = ['overview', 'vms', 'storage', 'hosts'] as const;

function One({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation('mod:vmware-esxi');
  const { snapshot, error, status, refresh, reload } = useSnapshot(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const [tab, setTab] = useState<(typeof TABS)[number]>('overview');
  const [busy, setBusy] = useState(false);
  const changed = () => void refresh().catch(() => reload());
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusDot status={status} />
        <span className="text-xs text-hud-muted">{snapshot ? t('lastCollect', { time: new Date(snapshot.ts).toLocaleString(i18n.language) }) : t('never')}</span>
        <Button className="ml-auto" disabled={busy || !canAct} onClick={() => { setBusy(true); void refresh().finally(() => setBusy(false)); }}>{t('refresh')}</Button>
        {error && <p role="alert" className="w-full text-sm text-hud-danger">{t('loadError')}</p>}
        {snapshot?.error && <p role="alert" className="w-full text-sm text-hud-danger">{errText(t, snapshot.error)}</p>}
      </div>
      {!snapshot?.hosts?.length ? <p className="text-sm text-hud-muted">{t('loading')}</p> : <>
        <div role="tablist" aria-label={t('title')} className="flex gap-1 border-b border-hud-border">
          {TABS.map((k) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k}
              className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>))}
        </div>
        <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
          {tab === 'overview' ? <Overview snapshot={snapshot} />
            : tab === 'vms' ? <Vms instanceId={instanceId} snapshot={snapshot} canAct={canAct} onChanged={changed} />
            : tab === 'storage' ? <Storage instanceId={instanceId} snapshot={snapshot} canAct={canAct} />
            : <Hosts instanceId={instanceId} snapshot={snapshot} canAct={canAct} onChanged={changed} />}
        </div>
      </>}
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:vmware-esxi');
  const { data = [] } = useInstances('vmware-esxi');
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  const current = id ?? data[0]?.id;
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 text-hud-text">
      <div className="flex items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        <div className="w-60"><InstancePicker moduleId="vmware-esxi" value={current} onChange={setId} /></div>
      </div>
      {current ? <One key={current} instanceId={current} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
    </div>
  );
}
