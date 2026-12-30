// Formulaire d'instance : le jeton n'est jamais pré-rempli ; un champ vide à l'édition conserve la valeur stockée.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, inputClass, type SettingsProps, CredentialSourcePicker, useVaultBindings } from '@ologicos/sdk';

type Test = { state: 'idle' | 'running' } | { state: 'ok'; login: string; count: number; owners: string[]; version: string } | { state: 'fail'; error: string };
type Key = 'instanceName' | 'baseUrl' | 'owner' | 'repos' | 'pollingIntervalSec';

export default function Settings({ moduleId, instance, onClose }: SettingsProps) {
  const { t } = useTranslation('mod:gitea');
  const c = instance?.config ?? {};
  const [f, setF] = useState({
    instanceName: instance?.name ?? '', baseUrl: String(c.baseUrl ?? ''), token: '', ignoreSslErrors: c.ignoreSslErrors === true, owner: String(c.owner ?? ''), repos: String(c.repos ?? ''),
    pollingIntervalSec: String(c.pollingIntervalSec ?? 300), allowAdministration: c.allowAdministration === true,
  });
  const [test, setTest] = useState<Test>({ state: 'idle' });
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vault = useVaultBindings(instance);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((cur) => ({ ...cur, [k]: v }));

  const poll = Number(f.pollingIntervalSec);
  const errors: Record<string, string | false> = {
    instanceName: !f.instanceName.trim() && t('settings.required'),
    baseUrl: !/^https?:\/\/[^\s/@?#]+(\/[^\s?#]*)?$/.test(f.baseUrl.trim()) && t('settings.urlFormat'),
    token: !vault.covers('token') && !instance && !f.token.trim() && t('settings.required'),
    owner: !!f.owner.trim() && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(f.owner.trim()) && t('settings.ownerFormat'),
    pollingIntervalSec: (!Number.isFinite(poll) || poll < 120 || poll > 3600) && t('settings.range', { min: 120, max: 3600 }),
  };
  const invalid = Object.values(errors).some(Boolean);
  const typed = f.token.trim() ? { token: f.token.trim() } : {};

  const runTest = async () => {
    setTest({ state: 'running' });
    try {
      const r = await apiFetch<{ ok: boolean; login?: string; repoCount?: number; owners?: string[]; version?: string; error?: string }>(`/api/modules/${moduleId}/test-connection`, {
        method: 'POST', json: { instanceId: instance?.id, ...vault.testPayload(), baseUrl: f.baseUrl.trim(), ignoreSslErrors: f.ignoreSslErrors, owner: f.owner.trim(), repos: f.repos.trim(), ...typed },
      });
      setTest(r.ok ? { state: 'ok', login: r.login ?? '', count: r.repoCount ?? 0, owners: r.owners ?? [], version: r.version ?? '' } : { state: 'fail', error: r.error ?? 'error' });
    } catch (e) { setTest({ state: 'fail', error: e instanceof ApiError ? e.message : 'error' }); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid || vault.incomplete) return;
    setSaving(true); setErr(null);
    try {
      const config = { instanceName: f.instanceName.trim(), baseUrl: f.baseUrl.trim(), ignoreSslErrors: f.ignoreSslErrors, owner: f.owner.trim(), repos: f.repos.trim(), pollingIntervalSec: poll, allowAdministration: f.allowAdministration, ...typed };
      const body = { name: f.instanceName.trim(), config };
      if (instance) await apiFetch(`/api/instances/${instance.id}`, { method: 'PATCH', json: { ...body, ...vault.payload() } });
      else await apiFetch('/api/instances', { method: 'POST', json: { moduleId, ...body, ...vault.payload() } });
      onClose();
    } catch (x) { setErr(x instanceof ApiError ? x.message : t('settings.saveError')); setSaving(false); }
  };

  const text = (k: Key, help?: string, type = 'text') => (
    <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(`module.fields.${k}`)}</span>
      <input className={inputClass} type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={!!errors[k]} />
      {help && <span className="text-xs text-hud-muted">{help}</span>}
      {errors[k] && <span className="text-xs text-hud-danger">{errors[k]}</span>}
    </label>
  );

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" data-testid="gt-settings">
      {text('instanceName')}{text('baseUrl', t('settings.urlHelp'), 'url')}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ignoreSslErrors} onChange={(e) => set('ignoreSslErrors', e.target.checked)} />{t('module.fields.ignoreSslErrors')}</label>
      <CredentialSourcePicker vault={vault} />
      {!vault.covers('token') && (
        <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.token')}</span>
          <input className={inputClass} type="password" autoComplete="off" value={f.token} placeholder={instance ? t('settings.secretUnchanged') : ''} onChange={(e) => set('token', e.target.value)} aria-invalid={!!errors.token} />
          <span className="text-xs text-hud-muted">{t('settings.tokenHelp')}</span>
          {errors.token && <span className="text-xs text-hud-danger">{errors.token}</span>}
        </label>)}
      {text('owner', t('settings.ownerHelp'))}{text('repos', t('settings.reposHelp'))}{text('pollingIntervalSec', undefined, 'number')}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.allowAdministration} onChange={(e) => set('allowAdministration', e.target.checked)} />{t('module.fields.allowAdministration')}</label>
      <span className="text-xs text-hud-muted">{t('settings.adminHelp')}</span>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={test.state === 'running' || !!errors.baseUrl || (!vault.covers('token') && !instance && !f.token)} onClick={() => void runTest()}>{test.state === 'running' ? t('settings.testing') : t('settings.test')}</Button>
        <span role="status" className={`text-sm ${test.state === 'ok' ? 'text-hud-ok' : 'text-hud-danger'}`}>
          {test.state === 'ok' && t('settings.testOk', { login: test.login, count: test.count, owners: test.owners.join(', '), version: test.version })}
          {test.state === 'fail' && t('settings.testFail', { reason: t(`errors.${test.error}`, { defaultValue: test.error }) })}
        </span>
      </div>
      {err && <p role="alert" className="text-sm text-hud-danger">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={invalid || vault.incomplete || saving}>{t('save')}</Button>
      </div>
    </form>
  );
}
