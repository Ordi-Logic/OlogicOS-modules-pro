import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InstancePicker, StatusDot, useAuthRole, useInstances, useWorkspaceHandoff, inputClass, type WorkspaceProps } from '@ologicos/sdk';
import { errText, MODULE, useSnapshot } from './useGithub';
import Repos from './tabs/Repos';
import Ci from './tabs/Ci';
import Pulls from './tabs/Pulls';
import Releases from './tabs/Releases';
import Security from './tabs/Security';
import Admin from './tabs/Admin';

const TABS = ['repos', 'ci', 'pulls', 'releases', 'security', 'admin'] as const;
type Tab = (typeof TABS)[number];

function One({ instanceId, adminEnabled }: { instanceId: string; adminEnabled: boolean }) {
  const { t, i18n } = useTranslation('mod:github');
  const { snapshot, error, status, refresh } = useSnapshot(instanceId);
  const canAct = useAuthRole(['admin', 'operator']);
  const isAdmin = useAuthRole(['admin']);
  const [tab, setTab] = useState<Tab>('repos');
  const [owner, setOwner] = useState('');
  const [search, setSearch] = useState('');
  const [adminRepo, setAdminRepo] = useState('');
  const all = snapshot?.repos ?? [];
  const owners = [...new Set(all.map((r) => r.owner))].sort();
  const repos = all.filter((r) => (!owner || r.owner === owner) && (!search || r.fullName.toLowerCase().includes(search.toLowerCase())));
  const props = { instanceId, repos, canAct, onChanged: () => void refresh().catch(() => {}) };
  const c = snapshot?.counts;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <StatusDot status={status} />
        <span>{t('header.repos')} {c?.repos ?? '—'}</span>
        <span className={c?.ciFailing ? 'text-hud-danger' : ''} data-testid="gh-h-ci">{t('header.ci')} {c?.ciFailing ?? '—'}</span>
        <span>{t('header.pulls')} {c?.pulls ?? '—'}</span>
        <span className={c?.alerts ? 'text-hud-warn' : ''}>{t('header.alerts')} {c?.alerts ?? '—'}</span>
        <Button className="ml-auto" onClick={() => refresh()}>{t('refresh')}</Button>
        <span className="w-full text-xs text-hud-muted">{snapshot ? t('lastCollect', { time: new Date(snapshot.ts).toLocaleString(i18n.language) }) : t('never')}</span>
        {error && <p role="alert" className="w-full text-hud-danger">{t('loadError')}</p>}
        {snapshot?.error && <p role="alert" className="w-full text-hud-danger">{errText(t, snapshot.error)}</p>}
        {snapshot?.truncated && <p className="w-full text-hud-warn">{t('truncated', { count: snapshot.counts.repos })}</p>}
        {!!snapshot?.missing.length && <p className="w-full text-hud-warn">{t('missing', { names: snapshot.missing.join(', ') })}</p>}
        {snapshot && c && c.collected < c.repos && <p className="w-full text-hud-muted">{t('collecting', { done: c.collected, total: c.repos })}</p>}
      </div>
      <div role="tablist" aria-label={t('title')} className="flex flex-wrap items-center gap-1 border-b border-hud-border">
        {TABS.filter((k) => k !== 'admin' || isAdmin).map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k}
            className={`px-3 py-1.5 text-sm ${tab === k ? 'border-b-2 border-hud-accent text-hud-primary' : 'text-hud-muted hover:text-hud-text'}`} onClick={() => setTab(k)}>{t(`tabs.${k}`)}</button>))}
        <input className={`${inputClass} ml-auto w-44`} aria-label={t('search')} placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        {owners.length > 1 && (
          <select className={inputClass} aria-label={t('owner')} value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">{t('allOwners')}</option>{owners.map((o) => <option key={o}>{o}</option>)}
          </select>)}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {!snapshot ? <p className="text-sm text-hud-muted">{t('loading')}</p>
          : tab === 'repos' ? <Repos {...props} onAdmin={isAdmin ? (name) => { setAdminRepo(name); setTab('admin'); } : undefined} />
          : tab === 'ci' ? <Ci {...props} />
          : tab === 'pulls' ? <Pulls {...props} />
          : tab === 'releases' ? <Releases {...props} />
          : tab === 'security' ? <Security {...props} />
          : isAdmin ? <Admin {...props} enabled={adminEnabled} selected={adminRepo} onSelect={setAdminRepo} /> : null}
      </div>
    </div>
  );
}

export default function Workspace({ initialInstanceId }: WorkspaceProps) {
  const { t } = useTranslation('mod:github');
  const { data = [] } = useInstances(MODULE);
  const [id, setId] = useState<string | undefined>(initialInstanceId);
  useWorkspaceHandoff(MODULE, (h) => { if (h.instanceId) setId(h.instanceId); });
  const current = id ?? data[0]?.id;
  const inst = data.find((i) => i.id === current);
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 text-hud-text">
      <div className="flex items-center gap-3">
        <h2 className="text-hud-primary">{t('title')}</h2>
        <div className="w-60"><InstancePicker moduleId={MODULE} value={current} onChange={setId} /></div>
      </div>
      {current ? <One key={current} instanceId={current} adminEnabled={inst?.config?.allowAdministration === true} /> : <p className="text-sm text-hud-muted">{t('empty')}</p>}
    </div>
  );
}
