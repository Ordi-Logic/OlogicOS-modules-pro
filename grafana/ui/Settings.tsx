// Formulaire d'instance : ajoute le test de connexion. Les secrets ne sont jamais pré-remplis (vide = inchangé).
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, CredentialSourcePicker, inputClass, useVaultBindings, type SettingsProps } from '@ologicos/sdk';
import { useErrText } from './useGrafana';

type Test = { state: 'idle' | 'running' } | { state: 'ok'; version: string; org: string; admin: boolean | null } | { state: 'fail'; reason: string };
const validUrl = (v: string) => { try { const u = new URL(v.trim()); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash; } catch { return false; } };

export default function Settings({ moduleId, instance, defaults, onClose }: SettingsProps) {
  const { t } = useTranslation('mod:grafana');
  const errText = useErrText();
  const c = instance?.config ?? defaults?.config ?? {};
  const [f, setF] = useState({
    instanceName: instance?.name ?? defaults?.name ?? '', baseUrl: String(c.baseUrl ?? ''), apiToken: '', adminUser: String(c.adminUser ?? ''), adminPassword: '',
    ignoreSslErrors: c.ignoreSslErrors !== false, pollingIntervalSec: String(c.pollingIntervalSec ?? 60),
  });
  const [test, setTest] = useState<Test>({ state: 'idle' });
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vault = useVaultBindings(instance);
  const set = (k: keyof typeof f, v: string | boolean) => setF((cur) => ({ ...cur, [k]: v }));

  const poll = Number(f.pollingIntervalSec);
  const errors = {
    instanceName: !f.instanceName.trim(), baseUrl: !validUrl(f.baseUrl),
    pollingIntervalSec: !Number.isFinite(poll) || poll < 15 || poll > 3600,
    apiToken: !vault.covers('apiToken') && !instance && !f.apiToken.trim(),
  };
  const invalid = Object.values(errors).some(Boolean);
  const secrets = () => ({ ...(f.apiToken.trim() ? { apiToken: f.apiToken.trim() } : {}), ...(f.adminPassword ? { adminPassword: f.adminPassword } : {}) });
  const config = () => ({
    instanceName: f.instanceName.trim(), baseUrl: f.baseUrl.trim(), ignoreSslErrors: f.ignoreSslErrors, pollingIntervalSec: poll,
    ...(vault.covers('adminUser') ? {} : { adminUser: f.adminUser.trim() }), ...secrets(),
  });

  const runTest = async () => {
    setTest({ state: 'running' });
    try {
      const r = await apiFetch<{ ok: boolean; version?: string | null; org?: string | null; admin?: boolean | null; error?: string }>(`/api/modules/${moduleId}/test-connection`, {
        method: 'POST',
        json: { instanceId: instance?.id, ...vault.testPayload(), baseUrl: f.baseUrl.trim(), ignoreSslErrors: f.ignoreSslErrors, ...(f.adminUser.trim() ? { adminUser: f.adminUser.trim() } : {}), ...secrets() },
      });
      setTest(r.ok ? { state: 'ok', version: r.version ?? '—', org: r.org ?? '—', admin: r.admin ?? null } : { state: 'fail', reason: errText(r.error ?? 'error') });
    } catch (e) { setTest({ state: 'fail', reason: errText(e instanceof ApiError ? e.message : 'error') }); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid || vault.incomplete) return;
    setSaving(true); setErr(null);
    try {
      const body = { name: f.instanceName.trim(), config: config() };
      if (instance) await apiFetch(`/api/instances/${instance.id}`, { method: 'PATCH', json: { ...body, ...vault.payload() } });
      else await apiFetch('/api/instances', { method: 'POST', json: { moduleId, ...body, ...vault.payload() } });
      onClose();
    } catch (x) { setErr(x instanceof ApiError ? x.message : t('settings.saveError')); setSaving(false); }
  };

  const field = (k: 'instanceName' | 'baseUrl' | 'apiToken' | 'adminUser' | 'adminPassword' | 'pollingIntervalSec', type = 'text', placeholder?: string) => (
    <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(`module.fields.${k}`)}</span>
      <input className={inputClass} type={type} autoComplete="off" value={f[k]} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} aria-invalid={k in errors && errors[k as keyof typeof errors]} />
    </label>
  );
  const kept = instance ? t('settings.secretUnchanged') : '';

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" data-testid="grafana-settings">
      {field('instanceName')}<CredentialSourcePicker vault={vault} />{field('baseUrl', 'text', 'http://192.168.1.10:3000')}
      {errors.baseUrl && f.baseUrl && <span className="text-xs text-hud-danger">{t('settings.urlFormat')}</span>}
      {!vault.covers('apiToken') && field('apiToken', 'password', kept)}
      <p className="text-xs text-hud-muted">{t('settings.adminHint')}</p>
      {!vault.covers('adminUser') && field('adminUser')}
      {!vault.covers('adminPassword') && field('adminPassword', 'password', kept)}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ignoreSslErrors} onChange={(e) => set('ignoreSslErrors', e.target.checked)} />{t('module.fields.ignoreSslErrors')}</label>
      {field('pollingIntervalSec', 'number')}
      {errors.pollingIntervalSec && <span className="text-xs text-hud-danger">{t('settings.range', { min: 15, max: 3600 })}</span>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={errors.baseUrl || errors.apiToken || test.state === 'running'} onClick={() => void runTest()}>{test.state === 'running' ? t('settings.testing') : t('settings.test')}</Button>
        <span role="status" className={`text-sm ${test.state === 'ok' ? 'text-hud-ok' : 'text-hud-danger'}`}>
          {test.state === 'ok' && t('settings.testOk', { version: test.version, org: test.org })}
          {test.state === 'ok' && test.admin !== null && ` ${t(test.admin ? 'settings.adminOk' : 'settings.adminFail')}`}
          {test.state === 'fail' && t('settings.testFail', { reason: test.reason })}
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
