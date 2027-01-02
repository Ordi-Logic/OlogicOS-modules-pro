import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, apiUpload, Button, inputClass, LATEST_RELEASE, RepoPicker, type RepoSelection, useConfirm } from '@ologicos/sdk';
import { appBase, base, errCode, errText, useOperation, type App } from '../api';
import OpOutput from '../OpOutput';

const NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const TEMPLATES = ['http', 'express', 'empty'] as const;
type Source = 'zip' | 'template' | 'github' | 'repository';

export default function Deploy({ instanceId, app, canAct, onChanged }: { instanceId: string; app: App | null; canAct: boolean; onChanged: () => void }) {
  const { confirm, dialog } = useConfirm();
  const { t } = useTranslation('mod:nodejs-pm2');
  const [name, setName] = useState(app?.name ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<Source>(app?.source ? (app.source.source ? 'repository' : 'github') : 'zip');
  const [repo, setRepo] = useState(app?.source && !app.source.source ? app.source.repo : '');
  const savedRef = app?.source && !app.source.source ? app.source.ref : '';
  const [latest, setLatest] = useState(savedRef === LATEST_RELEASE);
  const [gitRef, setGitRef] = useState(savedRef === LATEST_RELEASE ? '' : savedRef);
  const wantedRef = latest ? LATEST_RELEASE : gitRef.trim();
  const [picked, setPicked] = useState<RepoSelection>({ source: app?.source?.source ?? '', repo: app?.source?.source ? app.source.repo : '', ref: app?.source?.source ? app.source.ref : '' });
  const [token, setToken] = useState('');
  const [upToDate, setUpToDate] = useState(false);
  const [sending, setSending] = useState(false);
  const [template, setTemplate] = useState<string>(TEMPLATES[0]);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { op, start, running } = useOperation(instanceId, onChanged);
  const busy = running || sending || pct !== null;

  const fromTemplate = !app && source === 'template';
  const sources: Source[] = app ? ['zip', 'repository', 'github'] : ['zip', 'template', 'repository', 'github'];
  /** Chargement ou mise à jour depuis GitHub ; le jeton saisi n'est pas gardé dans la page. */
  const github = async (path: string, json: Record<string, string>) => {
    setErr(null); setUpToDate(false); setSending(true);
    try {
      const r = await apiFetch<{ operationId?: string; upToDate?: boolean }>(`${appBase(instanceId, name)}${path}`, { method: 'POST', json: { ...json, ...(token && path !== '/repository' ? { token } : {}) } });
      setToken('');
      if (r.operationId) start(r.operationId); else setUpToDate(!!r.upToDate);
    } catch (e) { setErr(errCode(e)); }
    setSending(false);
  };
  const create = async () => {
    setErr(null);
    try { start((await apiFetch<{ operationId: string }>(`${base(instanceId)}/apps`, { method: 'POST', json: { app: name, template } })).operationId); }
    catch (e) { setErr(errCode(e)); }
  };
  const send = async () => {
    if (!file) return;
    setErr(null); setPct(0);
    try {
      const r = await apiUpload<{ operationId: string }>(`${appBase(instanceId, name)}/deploy`, file, { onProgress: (s, total) => setPct(Math.round((s / total) * 100)) });
      start(r.operationId);
    } catch (e) { setErr(errCode(e)); }
    setPct(null);
  };
  const rollback = async (release: string) => {
    if (!app || !(await confirm({ message: t('deploy.confirmRollback', { release }), danger: true }))) return;
    setErr(null);
    try { start((await apiFetch<{ operationId: string }>(`${appBase(instanceId, app.name)}/rollback`, { method: 'POST', json: { release } })).operationId); }
    catch (e) { setErr(errCode(e)); }
  };

  const removeRelease = async (release: string) => {
    if (!app || !(await confirm({ message: t('deploy.confirmDeleteRelease', { release }), danger: true }))) return;
    setErr(null);
    try { start((await apiFetch<{ operationId: string }>(`${appBase(instanceId, app.name)}/releases/${encodeURIComponent(release)}`, { method: 'DELETE' })).operationId); }
    catch (e) { setErr(errCode(e)); }
  };

  return (
    <div className="flex flex-col gap-3">
      {app?.source && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-hud-border p-2 text-sm" data-testid="pm-github-source">
          <span>{t('deploy.github.current')}</span>
          <span className="font-mono">{app.source.repo} · {app.source.ref === LATEST_RELEASE ? t('deploy.github.latestRelease', { tag: app.source.tag ?? '' }) : app.source.ref} @ {app.source.sha.slice(0, 7)}</span>
          <Button variant="primary" data-testid="pm-github-update" disabled={!canAct || busy} onClick={() => void github('/github/update', {})}>{t('deploy.github.update')}</Button>
          {upToDate && <span role="status" className="text-hud-ok">{t('deploy.github.upToDate')}</span>}
        </div>)}
      <div className="flex flex-wrap gap-4 text-sm">{sources.map((s) => (
        <label key={s} className="flex items-center gap-2"><input type="radio" name="pm-source" checked={source === s} disabled={busy} data-testid={`pm-source-${s}`} onChange={() => setSource(s)} />{t(`deploy.source.${s}`)}</label>))}</div>
      <p className="text-xs text-hud-muted">{t(fromTemplate ? 'deploy.templateHint' : source === 'github' ? 'deploy.github.hint' : source === 'repository' ? 'deploy.repositoryHint' : 'deploy.hint')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.name')}</span>
          <input className={inputClass} value={name} disabled={!!app || busy} data-testid="pm-deploy-name" onChange={(e) => setName(e.target.value)} />
          {name && !NAME.test(name) && <span className="text-xs text-hud-danger">{t('errors.invalid_app')}</span>}</label>
        {fromTemplate ? (<>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.template')}</span>
            <select className={inputClass} value={template} disabled={busy} data-testid="pm-deploy-template" onChange={(e) => setTemplate(e.target.value)}>
              {TEMPLATES.map((k) => <option key={k} value={k}>{t(`deploy.templates.${k}`)}</option>)}
            </select></label>
          <Button variant="primary" data-testid="pm-deploy-create" disabled={!canAct || busy || !NAME.test(name)} onClick={() => void create()}>{t('deploy.create')}</Button>
        </>) : source === 'repository' ? (<>
          <RepoPicker moduleId="nodejs-pm2" releases value={picked} disabled={busy} onChange={setPicked} />
          <Button variant="primary" data-testid="pm-repository-load" disabled={!canAct || busy || !picked.source || !picked.repo || !NAME.test(name)} onClick={() => void github('/repository', { source: picked.source, repo: picked.repo, ...(picked.ref ? { ref: picked.ref } : {}) })}>{t('deploy.github.load')}</Button>
        </>) : source === 'github' ? (<>
          <label className="flex min-w-64 flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.github.repo')}</span>
            <input className={inputClass} value={repo} disabled={busy} placeholder="https://github.com/owner/repo" data-testid="pm-github-repo" onChange={(e) => setRepo(e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.github.follow')}</span>
            <select className={inputClass} value={latest ? 'release' : 'ref'} disabled={busy} data-testid="pm-github-mode" onChange={(e) => setLatest(e.target.value === 'release')}>
              <option value="ref">{t('deploy.github.ref')}</option>
              <option value="release">{t('deploy.github.release')}</option>
            </select></label>
          {!latest && (
            <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.github.ref')}</span>
              <input className={inputClass} value={gitRef} disabled={busy} placeholder={t('deploy.github.refDefault')} data-testid="pm-github-ref" onChange={(e) => setGitRef(e.target.value)} /></label>)}
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.github.token')}</span>
            <input type="password" autoComplete="new-password" className={inputClass} value={token} disabled={busy} placeholder={t(app?.source?.hasToken ? 'deploy.github.tokenKept' : 'deploy.github.tokenPrivate')} data-testid="pm-github-token" onChange={(e) => setToken(e.target.value)} /></label>
          <Button variant="primary" data-testid="pm-github-load" disabled={!canAct || busy || !repo.trim() || !NAME.test(name)} onClick={() => void github('/github', { repo: repo.trim(), ...(wantedRef ? { ref: wantedRef } : {}) })}>{t('deploy.github.load')}</Button>
        </>) : (<>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('deploy.file')}</span>
            <input type="file" accept=".zip,application/zip" className="text-sm" data-testid="pm-deploy-file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <Button variant="primary" data-testid="pm-deploy-send" disabled={!canAct || busy || !file || !NAME.test(name)} onClick={() => void send()}>{pct !== null ? t('deploy.uploading', { pct }) : t('deploy.send')}</Button>
        </>)}
      </div>
      {err && <p role="alert" className="text-sm text-hud-danger">{errText(t, err)}</p>}
      <OpOutput op={op} />
      {app && app.releases.length > 0 && (
        <div>
          <h3 className="hud-label">{t('deploy.releases')}</h3>
          <ul className="flex flex-col gap-1 text-sm">{app.releases.map((r) => (
            <li key={r} className="flex items-center gap-2"><span className="font-mono">{r}</span>
              {r === app.current ? <span className="text-xs text-hud-ok">{t('deploy.current')}</span> : (<>
                <Button className="px-2 py-0.5 text-xs" disabled={!canAct || busy} onClick={() => void rollback(r)}>{t('deploy.rollback')}</Button>
                <Button className="px-2 py-0.5 text-xs text-hud-danger" data-testid={`pm-release-delete-${r}`} disabled={!canAct || busy} onClick={() => void removeRelease(r)}>{t('deploy.deleteRelease')}</Button>
              </>)}</li>))}</ul>
        </div>)}
      {dialog}
    </div>
  );
}
