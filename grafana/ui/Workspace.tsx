import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, InstancePicker, StatusDot, useAction, useAuthRole, useInstances, type WorkspaceProps } from '@ologicos/sdk';
import { base, MODULE, useErrText, useSnapshot } from './useGrafana';
import Overview from './tabs/Overview';
import Dashboards from './tabs/Dashboards';
import Alerting from './tabs/Alerting';
import Admin from './tabs/Admin';
import Server from './tabs/Server';

type Tab = 'overview' | 'dashboards' | 'alerting' | 'admin' | 'server';

function One({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation('mod:grafana');
  const errText = useErrText();
  const { snapshot, status, error, reload } = useSnapshot(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const { run, busy, error: failed } = useAction();
  const [tab, setTab] = useState<Tab>('overview');
  const tabs: Tab[] = ['overview', 'dashboards', 'alerting', ...(isAdmin ? ['admin' as const] : []), 'server'];
  const refresh = async () => { await run(() => apiFetch(`${base(instanceId)}/refresh`, { method: 'POST', json: {} })); await reload(); };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusDot status={status} />
        <span className="text-xs text-hud-muted">{snapshot ? t('lastCollect', { time: new Date(snapshot.ts).toLocaleString(i18n.language) }) : t('never')}</span>
        {canAct && <Button className="ml-auto" disabled={busy} onClick={() => void refresh()}>{t('refresh')}</Button>}
        {error ? <p role="alert" className="w-full text-sm text-hud-danger">{t('loadError')}</p> : null}
        {failed && <p role="alert" className="w-full text-sm text-hud-danger">{errText(failed)}</p>}
      </div>
      <div role="tablist" aria-label={t('title')} className="flex flex-wrap gap-1 border-b border-hud-border">
        {tabs.map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k}
            className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {tab === 'overview' ? (snapshot ? <Overview snapshot={snapshot} /> : <p className="text-sm text-hud-muted">{t('never')}</p>)
          : tab === 'dashboards' ? <Dashboards instanceId={instanceId} canAct={canAct} />
          : tab === 'alerting' ? <Alerting instanceId={instanceId} canAct={canAct} />
          : tab === 'admin' ? <Admin instanceId={instanceId} adminConfigured={snapshot?.adminConfigured === true} />
          : <Server instanceId={instanceId} canAct={canAct} />}
      </div>
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:grafana');
  const { data = [] } = useInstances(MODULE);
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  const current = id ?? data[0]?.id;
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 text-hud-text">
      <div className="flex items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        <div className="w-60"><InstancePicker moduleId={MODULE} value={current} onChange={setId} /></div>
      </div>
      {current ? <One key={current} instanceId={current} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
    </div>
  );
}
