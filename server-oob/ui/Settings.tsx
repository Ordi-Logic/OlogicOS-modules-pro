// Formulaire d'instance personnalisé (autoGenerateFromSchema = false) : ajoute le test de connexion.
// Secrets jamais pré-remplis : un champ vide à l'édition conserve la valeur stockée.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, inputClass, type SettingsProps, CredentialSourcePicker, useVaultBindings } from '@ologicos/sdk';

const VENDORS = ['dell-idrac', 'supermicro-ipmi', 'generic-redfish', 'generic-ipmi'] as const;
const PROTOCOLS = ['redfish', 'ipmi', 'hybrid'] as const;
interface Form {
  instanceName: string; vendor: string; protocol: string; host: string; httpsPort: string; username: string; password: string;
  ignoreSslErrors: boolean; pollingIntervalSec: string; enableManualFanControl: boolean; maxTempThresholdC: string;
  snmpEnabled: boolean; snmpIntervalSec: string; snmpVersion: string; snmpPort: string; snmpCommunity: string; snmpV3User: string; snmpV3Level: string; snmpV3AuthKey: string; snmpV3PrivKey: string;
}
const LEVELS = ['noAuthNoPriv', 'authNoPriv', 'authPriv'] as const;
interface Probe { snmp?: { ok: boolean; idle?: boolean; error?: string } | null; model: string | null; serviceTag: string | null; bmcFirmware: string | null; biosVersion: string | null; powerState: string | null }
type Test = { state: 'idle' | 'running' } | ({ state: 'ok' } & Probe) | { state: 'fail'; reason: string };
const HOST = /^[A-Za-z0-9.:-]{1,253}$/;

export default function Settings({ moduleId, instance, onClose }: SettingsProps) {
  const { t } = useTranslation('mod:server-oob');
  const c = instance?.config ?? {};
  const [f, setF] = useState<Form>({
    instanceName: instance?.name ?? '', vendor: String(c.vendor ?? 'dell-idrac'), protocol: String(c.protocol ?? 'hybrid'), host: String(c.host ?? ''), httpsPort: String(c.httpsPort ?? 443),
    username: String(c.username ?? ''), password: '', ignoreSslErrors: c.ignoreSslErrors !== false, pollingIntervalSec: String(c.pollingIntervalSec ?? 15),
    enableManualFanControl: c.enableManualFanControl === true, maxTempThresholdC: String(c.maxTempThresholdC ?? 75),
    snmpEnabled: c.snmpEnabled === true, snmpIntervalSec: String(c.snmpIntervalSec ?? 15), snmpVersion: String(c.snmpVersion ?? 'v2c'), snmpPort: String(c.snmpPort ?? 161), snmpCommunity: '',
    snmpV3User: String(c.snmpV3User ?? ''), snmpV3Level: String(c.snmpV3Level ?? 'authPriv'), snmpV3AuthKey: '', snmpV3PrivKey: '',
  });
  const [test, setTest] = useState<Test>({ state: 'idle' });
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vault = useVaultBindings(instance);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const forced = f.vendor === 'generic-redfish' ? 'redfish' : f.vendor === 'generic-ipmi' ? 'ipmi' : null;
  const protocol = forced ?? f.protocol;

  const port = Number(f.httpsPort); const poll = Number(f.pollingIntervalSec); const maxT = Number(f.maxTempThresholdC);
  const snmpAllowed = f.vendor === 'dell-idrac' || f.vendor === 'supermicro-ipmi';
  const snmpOn = snmpAllowed && f.snmpEnabled;
  const snmpPort = Number(f.snmpPort); const snmpPoll = Number(f.snmpIntervalSec);
  const errors = {
    snmpPort: snmpOn && (!Number.isInteger(snmpPort) || snmpPort < 1 || snmpPort > 65535),
    snmpIntervalSec: snmpOn && (!Number.isFinite(snmpPoll) || snmpPoll < 5 || snmpPoll > 3600),
    instanceName: !f.instanceName.trim(), host: !HOST.test(f.host.trim()), username: !vault.covers('username') && !f.username.trim(),
    httpsPort: !Number.isInteger(port) || port < 1 || port > 65535,
    pollingIntervalSec: !Number.isFinite(poll) || poll < 5 || poll > 3600,
    maxTempThresholdC: !Number.isFinite(maxT) || maxT < 30 || maxT > 110,
    password: !vault.covers('password') && !instance && !f.password,
  };
  const invalid = Object.values(errors).some(Boolean);

  // Secrets SNMP : envoyés seulement s'ils sont saisis (vide = valeur conservée).
  const snmpConfig = () => (!snmpOn ? {} : {
    snmpVersion: f.snmpVersion, snmpPort,
    ...(f.snmpVersion === 'v3'
      ? { ...(vault.covers('snmpV3User') ? {} : { snmpV3User: f.snmpV3User.trim(), snmpV3Level: f.snmpV3Level }), ...(f.snmpV3AuthKey ? { snmpV3AuthKey: f.snmpV3AuthKey } : {}), ...(f.snmpV3PrivKey ? { snmpV3PrivKey: f.snmpV3PrivKey } : {}) }
      : f.snmpCommunity ? { snmpCommunity: f.snmpCommunity } : {}),
  });

  const config = () => ({
    snmpEnabled: snmpOn, ...snmpConfig(), ...(snmpOn ? { snmpIntervalSec: snmpPoll } : {}),
    instanceName: f.instanceName.trim(), vendor: f.vendor, protocol, host: f.host.trim(), httpsPort: port, username: f.username.trim(), ignoreSslErrors: f.ignoreSslErrors,
    pollingIntervalSec: poll, enableManualFanControl: f.enableManualFanControl, maxTempThresholdC: maxT, ...(f.password ? { password: f.password } : {}),
  });

  const runTest = async () => {
    setTest({ state: 'running' });
    try {
      const r = await apiFetch<{ ok: boolean; error?: string } & Probe>(`/api/modules/${moduleId}/test-connection`, {
        method: 'POST',
        json: { instanceId: instance?.id, ...vault.testPayload(), host: f.host.trim(), httpsPort: port, username: f.username.trim(), vendor: f.vendor, protocol, ignoreSslErrors: f.ignoreSslErrors, ...(f.password ? { password: f.password } : {}), snmpEnabled: snmpOn, ...snmpConfig() },
      });
      setTest(r.ok ? { state: 'ok', model: r.model, serviceTag: r.serviceTag, bmcFirmware: r.bmcFirmware, biosVersion: r.biosVersion, powerState: r.powerState, snmp: r.snmp } : { state: 'fail', reason: t(`errors.${r.error}`, { defaultValue: r.error ?? t('errors.error') }) });
    } catch (e) { setTest({ state: 'fail', reason: e instanceof ApiError ? e.message : t('errors.error') }); }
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

  const range = (k: keyof typeof errors) => (k === 'httpsPort' ? t('settings.range', { min: 1, max: 65535 }) : k === 'pollingIntervalSec' || k === 'snmpIntervalSec' ? t('settings.range', { min: 5, max: 3600 }) : k === 'snmpPort' ? t('settings.range', { min: 1, max: 65535 }) : k === 'maxTempThresholdC' ? t('settings.range', { min: 30, max: 110 }) : t('settings.required'));
  const field = (k: 'instanceName' | 'host' | 'httpsPort' | 'username' | 'pollingIntervalSec' | 'maxTempThresholdC' | 'snmpIntervalSec' | 'snmpPort', type = 'text') => (
    <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(`module.fields.${k}`)}</span>
      <input className={inputClass} type={type} value={f[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={errors[k]} />
      {errors[k] && <span className="text-xs text-hud-danger">{range(k)}</span>}
    </label>
  );

  const secret = (k: 'snmpCommunity' | 'snmpV3AuthKey' | 'snmpV3PrivKey') => (
    <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t(`module.fields.${k}`)}</span>
      <input className={inputClass} type="password" autoComplete="off" value={f[k]} placeholder={instance ? t('settings.secretUnchanged') : ''} onChange={(e) => set(k, e.target.value)} />
    </label>
  );

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" data-testid="oob-settings">
      {field('instanceName')}<CredentialSourcePicker vault={vault} />
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.vendor')}</span>
        <select className={inputClass} value={f.vendor} onChange={(e) => set('vendor', e.target.value)}>{VENDORS.map((v) => <option key={v} value={v}>{t(`vendors.${v}`)}</option>)}</select></label>
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.protocol')}</span>
        <select className={inputClass} value={protocol} disabled={!!forced} onChange={(e) => set('protocol', e.target.value)}>{PROTOCOLS.map((p) => <option key={p} value={p}>{t(`protocols.${p}`)}</option>)}</select></label>
      {field('host')}{protocol !== 'ipmi' && field('httpsPort', 'number')}{!vault.covers('username') && field('username')}
      {!vault.covers('password') && (
      <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.password')}</span>
        <input className={inputClass} type="password" autoComplete="off" value={f.password} placeholder={instance ? t('settings.secretUnchanged') : ''} onChange={(e) => set('password', e.target.value)} aria-invalid={errors.password} />
        {errors.password && <span className="text-xs text-hud-danger">{t('settings.required')}</span>}
      </label>
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ignoreSslErrors} onChange={(e) => set('ignoreSslErrors', e.target.checked)} />{t('module.fields.ignoreSslErrors')}</label>
      {field('pollingIntervalSec', 'number')}
      {snmpAllowed && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.snmpEnabled} onChange={(e) => set('snmpEnabled', e.target.checked)} />{t('module.fields.snmpEnabled')}</label>
      )}
      {snmpOn && (<>
        <p className="text-xs text-hud-warn">{t(f.vendor === 'supermicro-ipmi' ? 'settings.snmpHintSupermicro' : 'settings.snmpHint')}</p>
        {field('snmpIntervalSec', 'number')}
        <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.snmpVersion')}</span>
          <select className={inputClass} value={f.snmpVersion} onChange={(e) => set('snmpVersion', e.target.value)}><option value="v2c">v2c</option><option value="v3">v3</option></select></label>
        {field('snmpPort', 'number')}
        {f.snmpVersion === 'v2c' && secret('snmpCommunity')}
        {f.snmpVersion === 'v3' && !vault.covers('snmpV3User') && (<>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.snmpV3User')}</span>
            <input className={inputClass} value={f.snmpV3User} onChange={(e) => set('snmpV3User', e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('module.fields.snmpV3Level')}</span>
            <select className={inputClass} value={f.snmpV3Level} onChange={(e) => set('snmpV3Level', e.target.value)}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></label>
          {f.snmpV3Level !== 'noAuthNoPriv' && secret('snmpV3AuthKey')}
          {f.snmpV3Level === 'authPriv' && secret('snmpV3PrivKey')}
        </>)}
      </>)}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enableManualFanControl} onChange={(e) => set('enableManualFanControl', e.target.checked)} />{t('module.fields.enableManualFanControl')}</label>
      {f.enableManualFanControl && <p className="text-xs text-hud-warn">{t('settings.fanWarning')}</p>}
      {field('maxTempThresholdC', 'number')}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" data-testid="oob-test" disabled={errors.host || errors.username || errors.httpsPort || test.state === 'running' || (!instance && errors.password)} onClick={() => void runTest()}>
          {test.state === 'running' ? t('settings.testing') : t('settings.test')}
        </Button>
        <span role="status" className={`text-sm ${test.state === 'ok' ? 'text-hud-ok' : 'text-hud-danger'}`} data-testid="oob-test-result">
          {test.state === 'ok' && t('settings.testOk', { model: test.model ?? '—', tag: test.serviceTag ?? '—', firmware: test.bmcFirmware ?? '—', power: test.powerState ? t(`power.${test.powerState}`, { defaultValue: test.powerState }) : '—' })}
          {test.state === 'fail' && t('settings.testFail', { reason: test.reason })}
        </span>
        {test.state === 'ok' && test.snmp && (
          <span className={`text-sm ${!test.snmp.ok ? 'text-hud-danger' : test.snmp.idle ? 'text-hud-warn' : 'text-hud-ok'}`} data-testid="oob-test-snmp">
            {test.snmp.ok ? t(test.snmp.idle ? 'settings.snmpIdle' : 'settings.snmpOk') : t('settings.snmpFail', { reason: t(`errors.${test.snmp.error}`, { defaultValue: test.snmp.error ?? t('errors.error') }) })}
          </span>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-hud-danger">{err}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onClose}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={invalid || vault.incomplete || saving}>{t('save')}</Button>
      </div>
    </form>
  );
}
