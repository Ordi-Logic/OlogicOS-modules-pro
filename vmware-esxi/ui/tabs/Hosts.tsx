import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog, apiFetch, ApiError, Button, HudPanel, inputClass, useAuthRole } from '@ologicos/sdk';
import { base, enc, errText, send, useOperation, type HostConfig, type Snapshot } from '../useVmware';
import Status from '../components/Status';

type Confirm = { title: string; warning: string; label: string; expect?: string; run: () => void };
const list = (v: string) => v.split(/[\s,]+/).filter(Boolean);

export default function Hosts({ instanceId, snapshot, canAct, onChanged }: { instanceId: string; snapshot: Snapshot; canAct: boolean; onChanged: () => void }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const isAdmin = useAuthRole(['admin']);
  const [picked, setPicked] = useState('');
  const host = picked || snapshot.hosts[0]?.id || '';
  const [config, setConfig] = useState<HostConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [vswitch, setVswitch] = useState({ name: '', uplinks: '' });
  const [group, setGroup] = useState({ name: '', vswitch: '', vlan: '0' });
  const [ntp, setNtp] = useState('');
  const url = `${base(instanceId)}/hosts/${enc(host)}`;

  const load = useCallback(async () => {
    if (!host) return;
    try {
      const c = await apiFetch<HostConfig>(`${url}/config`);
      setConfig(c); setNtp(c.ntp.join(', ')); setError(null);
    } catch (e) { setConfig(null); setError(e instanceof ApiError ? e.message : 'error'); }
  }, [url, host]);
  useEffect(() => { void load(); }, [load]);

  const op = useOperation(instanceId, () => { void load(); onChanged(); });
  const act = (method: 'POST' | 'PUT' | 'DELETE', path: string, json?: unknown) => op.run(() => send(method, `${url}${path}`, json));
  const off = !canAct || op.busy;
  const locked = !isAdmin || op.busy;
  const ask = (c: Confirm) => setConfirm(c);
  const target = group.vswitch || config?.vswitches[0]?.name || '';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select className={inputClass} aria-label={t('create.host')} value={host} onChange={(e) => setPicked(e.target.value)}>{snapshot.hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        <Button disabled={off} onClick={() => act('POST', '/rescan')}>{t('host.rescan')}</Button>
        {config && <>
          <Button disabled={off} onClick={() => ask({ title: t('confirm.maintenance.title'), warning: t(config.maintenance ? 'confirm.maintenance.exit' : 'confirm.maintenance.enter', { name: config.name }), label: t(config.maintenance ? 'host.exitMaintenance' : 'host.enterMaintenance'), run: () => act('POST', '/maintenance', { enabled: !config.maintenance }) })}>{t(config.maintenance ? 'host.exitMaintenance' : 'host.enterMaintenance')}</Button>
          {(['reboot', 'shutdown'] as const).map((a) => (
            <Button key={a} disabled={locked || !config.maintenance} onClick={() => ask({ title: t(`confirm.host_${a}.title`), warning: t(`confirm.host_${a}.warning`, { name: config.name }), label: t(`host.${a}`), expect: config.name, run: () => act('POST', `/power/${a}`, { confirmName: config.name }) })}>{t(`host.${a}`)}</Button>
          ))}
        </>}
      </div>
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      <Status error={op.error} task={op.task} />

      {config && <>
        <HudPanel title={t('host.network')}>
          <div className="flex flex-col gap-2 p-3 text-sm">
            <p className="text-xs text-hud-muted">{t('host.nics')} {config.nics.map((n) => `${n.device}${n.speedMb ? ` (${n.speedMb})` : ''}`).join(', ')}</p>
            {config.vswitches.map((v) => (
              <div key={v.name} className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{v.name} · MTU {v.mtu} · {v.uplinks.join(', ') || t('none')}</span>
                <Button disabled={locked || v.management} onClick={() => ask({ title: t('confirm.removeVswitch.title'), warning: t('confirm.removeVswitch.warning', { name: v.name }), label: t('drawer.remove'), run: () => act('DELETE', `/vswitches/${enc(v.name)}`) })}>{t('drawer.remove')}</Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <input className={inputClass} aria-label={t('host.vswitchName')} placeholder={t('host.vswitchName')} value={vswitch.name} onChange={(e) => setVswitch({ ...vswitch, name: e.target.value })} />
              <input className={inputClass} aria-label={t('host.uplinks')} placeholder="vmnic1, vmnic2" value={vswitch.uplinks} onChange={(e) => setVswitch({ ...vswitch, uplinks: e.target.value })} />
              <Button disabled={locked || !vswitch.name.trim()} onClick={() => act('POST', '/vswitches', { name: vswitch.name.trim(), uplinks: list(vswitch.uplinks) })}>{t('host.addVswitch')}</Button>
            </div>
            <h4 className="hud-label">{t('host.portgroups')}</h4>
            {config.portgroups.map((g) => (
              <div key={g.name} className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{g.name} · {g.vswitch} · VLAN {g.vlan}{g.management ? ` · ${t('host.management')}` : ''}</span>
                <Button disabled={locked || g.management} onClick={() => ask({ title: t('confirm.removePortgroup.title'), warning: t('confirm.removePortgroup.warning', { name: g.name }), label: t('drawer.remove'), run: () => act('DELETE', `/portgroups/${enc(g.name)}`) })}>{t('drawer.remove')}</Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <input className={inputClass} aria-label={t('host.portgroupName')} placeholder={t('host.portgroupName')} value={group.name} onChange={(e) => setGroup({ ...group, name: e.target.value })} />
              <select className={inputClass} aria-label={t('host.vswitchName')} value={target} onChange={(e) => setGroup({ ...group, vswitch: e.target.value })}>{config.vswitches.map((v) => <option key={v.name}>{v.name}</option>)}</select>
              <input className={`${inputClass} w-24`} type="number" min={0} max={4095} aria-label="VLAN" value={group.vlan} onChange={(e) => setGroup({ ...group, vlan: e.target.value })} />
              <Button disabled={locked || !group.name.trim() || !target} onClick={() => act('POST', '/portgroups', { name: group.name.trim(), vswitch: target, vlan: Number(group.vlan) })}>{t('host.addPortgroup')}</Button>
            </div>
          </div>
        </HudPanel>

        <HudPanel title={t('host.services')}>
          <div className="flex flex-col gap-2 p-3 text-sm">
            {config.services.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{s.label} · <span className={s.running ? 'text-hud-ok' : 'text-hud-muted'}>{t(s.running ? 'host.running' : 'host.stopped')}</span> · {t(`host.policy.${s.policy}`, { defaultValue: s.policy })}</span>
                <Button disabled={locked || (s.running && s.protected)} onClick={() => act('POST', `/services/${enc(s.id)}/${s.running ? 'stop' : 'start'}`)}>{t(s.running ? 'actions.stop' : 'actions.start')}</Button>
                <Button disabled={locked || (s.policy !== 'off' && s.protected)} onClick={() => act('POST', `/services/${enc(s.id)}/${s.policy === 'off' ? 'on' : 'off'}`)}>{t(s.policy === 'off' ? 'host.enableAtBoot' : 'host.disableAtBoot')}</Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <input className={`${inputClass} flex-1`} aria-label={t('host.ntp')} placeholder={t('host.ntp')} value={ntp} onChange={(e) => setNtp(e.target.value)} />
              <Button disabled={locked} onClick={() => act('PUT', '/ntp', { servers: list(ntp) })}>{t('host.saveNtp')}</Button>
            </div>
          </div>
        </HudPanel>

        <HudPanel title={t('host.autostart')}>
          <div className="flex flex-col gap-2 p-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" disabled={off} checked={config.autostart.enabled} onChange={(e) => act('PUT', '/autostart', { enabled: e.target.checked })} />{t('host.autostartEnabled')}</label>
            {config.autostart.vms.map((v) => (
              <label key={v.vm} className="flex items-center gap-2"><input type="checkbox" disabled={off} checked={v.enabled} onChange={(e) => act('PUT', '/autostart', { vm: v.vm, start: e.target.checked, order: -1, delaySec: -1 })} />{v.name}</label>
            ))}
          </div>
        </HudPanel>
      </>}
      {confirm && <ConfirmDialog title={confirm.title} warning={confirm.warning} confirmLabel={confirm.label} expect={confirm.expect} expectLabel={t('confirm.type', { name: confirm.expect })} expectName={t('confirm.typeLabel')} busy={op.busy} onCancel={() => setConfirm(null)} onConfirm={() => { confirm.run(); setConfirm(null); }} />}
    </div>
  );
}
