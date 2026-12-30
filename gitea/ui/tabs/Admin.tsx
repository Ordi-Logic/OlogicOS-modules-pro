import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, HudPanel, inputClass, useAction } from '@ologicos/sdk';
import { base, errText, repoUrl, send } from '../useGitea';
import { ConfirmDialog, type Pending } from '../components/common';
import type { TabProps } from './types';

interface Administration {
  repo: { fullName: string; archived: boolean }; branch: string; adminEnabled: boolean;
  settings: { description: string | null; private: boolean; hasIssues: boolean; hasWiki: boolean; deleteBranchOnMerge: boolean | null };
  protection: { requiredReviews: number | null; requiredChecks: string[] | null; enforceAdmins: boolean } | null;
  collaborators: { login: string; role: string }[] | null;
  secrets: { name: string; updatedAt: string }[] | null;
  webhooks: { id: number; host: string | null; events: string[]; active: boolean }[] | null;
}
const PERMISSIONS = ['read', 'write', 'admin'] as const;

/** Panneau replié par défaut ; le `fieldset` reste à l'intérieur pour ne pas désactiver le bouton de dépliage. */
const Panel = ({ title, disabled, children }: { title: string; disabled: boolean; children: ReactNode }) => (
  <HudPanel title={title} collapsible defaultOpen={false}>
    <fieldset disabled={disabled} className="contents">{children}</fieldset>
  </HudPanel>
);

export default function Admin({ instanceId, repos, enabled, selected, onSelect, onChanged, plainHttp }: TabProps & { enabled: boolean; selected: string; onSelect: (v: string) => void; plainHttp: boolean }) {
  const { t } = useTranslation('mod:gitea');
  const { run, busy, error } = useAction();
  const [data, setData] = useState<Administration | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [create, setCreate] = useState({ name: '', organization: '', private: true });
  const url = selected ? repoUrl(instanceId, selected) : '';

  const load = useCallback(async () => {
    setData(null); setLoadError(null);
    if (!url) return;
    try { setData(await apiFetch<Administration>(`${url}/administration`)); }
    catch (e) { setLoadError(e instanceof ApiError ? e.message : 'error'); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const act = async (target: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', json?: unknown) => {
    const ok = await run(async () => { await send(target, method, json); return true; }, { success: true });
    if (ok) { onChanged(); await load(); }
    return ok;
  };
  const confirm = (title: string, warning: string, confirmLabel: string, doIt: () => Promise<unknown>) => setPending({ title, warning, confirmLabel, run: doIt });

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name: create.name.trim(), private: create.private, ...(create.organization.trim() ? { organization: create.organization.trim() } : {}) };
    if (await act(`${base(instanceId)}/repos`, 'POST', body)) setCreate({ name: '', organization: create.organization, private: true });
  };

  return (
    <div className="flex flex-col gap-4" data-testid="gt-admin">
      {!enabled && <p className="text-sm text-hud-warn">{t('admin.disabled')}</p>}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      <Panel title={t('admin.create')} disabled={!enabled || busy}>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void submitCreate(e)}>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('repos.name')}</span><input className={inputClass} value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} required /></label>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('admin.organization')}</span><input className={inputClass} value={create.organization} onChange={(e) => setCreate({ ...create, organization: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={create.private} onChange={(e) => setCreate({ ...create, private: e.target.checked })} />{t('repos.private')}</label>
          <Button type="submit" variant="primary" disabled={!enabled || !create.name.trim()}>{t('admin.createBtn')}</Button>
        </form>
      </Panel>
      <label className="flex items-center gap-2 text-sm"><span className="hud-label">{t('admin.repo')}</span>
        <select className={inputClass} value={selected} onChange={(e) => onSelect(e.target.value)}>
          <option value="">{t('issues.chooseRepo')}</option>{repos.map((r) => <option key={r.fullName}>{r.fullName}</option>)}
        </select></label>
      {loadError && <p role="alert" className="text-sm text-hud-danger">{errText(t, loadError)}</p>}
      {selected && !data && !loadError && <p className="text-sm text-hud-muted">{t('loading')}</p>}
      {data && <RepoPanels key={data.repo.fullName} data={data} url={url} disabled={!enabled || busy} act={act} confirm={confirm} plainHttp={plainHttp} />}
      {pending && <ConfirmDialog pending={pending} busy={busy} onClose={() => setPending(null)} />}
    </div>
  );
}

function RepoPanels({ data, url, disabled, act, confirm, plainHttp }: {
  data: Administration; url: string; disabled: boolean; plainHttp: boolean;
  act: (target: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', json?: unknown) => Promise<unknown>;
  confirm: (title: string, warning: string, confirmLabel: string, doIt: () => Promise<unknown>) => void;
}) {
  const { t } = useTranslation('mod:gitea');
  const repo = data.repo.fullName;
  const s = data.settings;
  const [settings, setSettings] = useState({ description: s.description ?? '', private: s.private, hasIssues: s.hasIssues, hasWiki: s.hasWiki, deleteBranchOnMerge: s.deleteBranchOnMerge === true });
  const [reviews, setReviews] = useState(String(data.protection?.requiredReviews ?? 1));
  const [admins, setAdmins] = useState(data.protection?.enforceAdmins === true);
  const [user, setUser] = useState({ login: '', permission: 'write' });
  const [secret, setSecret] = useState({ name: '', value: '' });
  const [hook, setHook] = useState({ url: '', events: 'push', secret: '' });
  const denied = <p className="text-sm text-hud-muted">{t('admin.denied')}</p>;
  const check = (k: 'private' | 'hasIssues' | 'hasWiki' | 'deleteBranchOnMerge') => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings[k]} onChange={(e) => setSettings({ ...settings, [k]: e.target.checked })} />{t(`admin.fields.${k}`)}</label>
  );
  const saveSettings = () => {
    const doIt = () => act(`${url}/settings`, 'PATCH', settings);
    if (s.private && !settings.private) confirm(t('admin.publicTitle'), t('admin.publicText', { repo }), t('admin.save'), doIt);
    else void doIt();
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel title={t('admin.settings')} disabled={disabled}>
        <div className="flex flex-col gap-2">
          <input className={inputClass} aria-label={t('admin.fields.description')} placeholder={t('admin.fields.description')} maxLength={350} value={settings.description} onChange={(e) => setSettings({ ...settings, description: e.target.value })} />
          <div className="flex flex-wrap gap-4">{check('private')}{check('hasIssues')}{check('hasWiki')}{check('deleteBranchOnMerge')}</div>
          <div className="flex gap-2">
            <Button variant="primary" onClick={saveSettings}>{t('admin.save')}</Button>
            <Button onClick={() => confirm(t(data.repo.archived ? 'admin.unarchive' : 'admin.archive'), t(data.repo.archived ? 'admin.unarchiveText' : 'admin.archiveText', { repo }), t(data.repo.archived ? 'admin.unarchive' : 'admin.archive'), () => act(`${url}/archive`, 'POST', { archived: !data.repo.archived }))}>{t(data.repo.archived ? 'admin.unarchive' : 'admin.archive')}</Button>
          </div>
        </div>
      </Panel>
      <Panel title={t('admin.protection', { branch: data.branch })} disabled={disabled}>
        <p className="mb-2 text-sm">{data.protection ? t('admin.protected') : t('admin.unprotected')}{data.protection?.requiredChecks?.length ? ` · ${data.protection.requiredChecks.join(', ')}` : ''}</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><span className="hud-label">{t('admin.reviews')}</span><input className={`${inputClass} w-20`} type="number" min={0} max={6} value={reviews} onChange={(e) => setReviews(e.target.value)} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={admins} onChange={(e) => setAdmins(e.target.checked)} />{t('admin.enforceAdmins')}</label>
          <Button variant="primary" onClick={() => confirm(t('admin.protect'), t('admin.protectText', { repo, branch: data.branch }), t('admin.protect'), () => act(`${url}/protection`, 'PUT', { branch: data.branch, requiredReviews: Number(reviews), enforceAdmins: admins }))}>{t('admin.protect')}</Button>
          {data.protection && <Button onClick={() => confirm(t('admin.unprotect'), t('admin.unprotectText', { repo, branch: data.branch }), t('admin.unprotect'), () => act(`${url}/protection/remove`, 'POST', { branch: data.branch }))}>{t('admin.unprotect')}</Button>}
        </div>
      </Panel>
      <Panel title={t('admin.collaborators')} disabled={disabled}>
        {data.collaborators === null ? denied : (
          <ul className="mb-2 text-sm">{data.collaborators.map((c) => (
            <li key={c.login} className="flex items-center justify-between border-t border-hud-border/50 py-1 first:border-0">
              <span>{c.login} <span className="text-hud-muted">{c.role}</span></span>
              <Button onClick={() => confirm(t('admin.remove'), t('admin.removeUserText', { user: c.login, repo }), t('admin.remove'), () => act(`${url}/collaborators/${encodeURIComponent(c.login)}`, 'DELETE'))}>{t('admin.remove')}</Button>
            </li>))}</ul>)}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const login = user.login.trim(); confirm(t('admin.addUser'), t('admin.addUserText', { user: login, repo, permission: user.permission }), t('admin.addUser'), async () => { if (await act(`${url}/collaborators/${encodeURIComponent(login)}`, 'PUT', { permission: user.permission })) setUser({ ...user, login: '' }); }); }}>
          <input className={inputClass} aria-label={t('admin.user')} placeholder={t('admin.user')} value={user.login} onChange={(e) => setUser({ ...user, login: e.target.value })} required />
          <select className={inputClass} aria-label={t('admin.permission')} value={user.permission} onChange={(e) => setUser({ ...user, permission: e.target.value })}>{PERMISSIONS.map((p) => <option key={p} value={p}>{t(`admin.permissions.${p}`)}</option>)}</select>
          <Button type="submit">{t('admin.addUser')}</Button>
        </form>
      </Panel>
      <Panel title={t('admin.secrets')} disabled={disabled}>
        {plainHttp && <p className="mb-2 text-sm text-hud-warn">{t('admin.plainHttp')}</p>}
        {data.secrets === null ? denied : (
          <ul className="mb-2 text-sm">{data.secrets.map((x) => (
            <li key={x.name} className="flex items-center justify-between border-t border-hud-border/50 py-1 first:border-0">
              <span>{x.name}</span>
              <Button onClick={() => confirm(t('admin.remove'), t('admin.removeSecretText', { name: x.name, repo }), t('admin.remove'), () => act(`${url}/secrets/${encodeURIComponent(x.name)}`, 'DELETE'))}>{t('admin.remove')}</Button>
            </li>))}</ul>)}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void act(`${url}/secrets/${encodeURIComponent(secret.name.trim())}`, 'PUT', { value: secret.value }).then((ok) => { if (ok) setSecret({ name: '', value: '' }); }); }}>
          <input className={inputClass} aria-label={t('admin.secretName')} placeholder={t('admin.secretName')} pattern="[A-Za-z_][A-Za-z0-9_]*" value={secret.name} onChange={(e) => setSecret({ ...secret, name: e.target.value })} required />
          <input className={inputClass} type="password" autoComplete="new-password" aria-label={t('admin.secretValue')} placeholder={t('admin.secretValue')} value={secret.value} onChange={(e) => setSecret({ ...secret, value: e.target.value })} required />
          <Button type="submit">{t('admin.saveSecret')}</Button>
        </form>
      </Panel>
      <Panel title={t('admin.webhooks')} disabled={disabled}>
        {data.webhooks === null ? denied : (
          <ul className="mb-2 text-sm">{data.webhooks.map((h) => (
            <li key={h.id} className="flex items-center justify-between border-t border-hud-border/50 py-1 first:border-0">
              <span>{h.host} <span className="text-hud-muted">{h.events.join(', ')}</span></span>
              <Button onClick={() => confirm(t('admin.remove'), t('admin.removeHookText', { host: h.host, repo }), t('admin.remove'), () => act(`${url}/webhooks/${h.id}`, 'DELETE'))}>{t('admin.remove')}</Button>
            </li>))}</ul>)}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const body = { url: hook.url.trim(), events: hook.events.split(/[\s,]+/).filter(Boolean), ...(hook.secret ? { secret: hook.secret } : {}) }; confirm(t('admin.addHook'), t('admin.addHookText', { repo, url: body.url }), t('admin.addHook'), async () => { if (await act(`${url}/webhooks`, 'POST', body)) setHook({ url: '', events: 'push', secret: '' }); }); }}>
          <input className={`${inputClass} min-w-64 flex-1`} type="url" aria-label={t('admin.hookUrl')} placeholder="https://" value={hook.url} onChange={(e) => setHook({ ...hook, url: e.target.value })} required />
          <input className={inputClass} aria-label={t('admin.hookEvents')} placeholder={t('admin.hookEvents')} value={hook.events} onChange={(e) => setHook({ ...hook, events: e.target.value })} />
          <input className={inputClass} type="password" autoComplete="new-password" aria-label={t('admin.hookSecret')} placeholder={t('admin.hookSecret')} value={hook.secret} onChange={(e) => setHook({ ...hook, secret: e.target.value })} />
          <Button type="submit">{t('admin.addHook')}</Button>
        </form>
      </Panel>
    </div>
  );
}
