import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, HudPanel, inputClass } from '@ologicos/sdk';
import { base, enc, fmtBytes, fmtUptime, send, useOperation, vmText, type Snapshot, type Vm } from '../useVmware';
import ConfirmDialog from '../components/ConfirmDialog';
import CreateVmDialog from '../components/CreateVmDialog';
import Status from '../components/Status';
import VmDrawer from '../components/VmDrawer';

type Act = 'start' | 'shutdown' | 'reboot' | 'stop' | 'reset' | 'suspend';
const NEEDS_CONFIRM: Act[] = ['shutdown', 'reboot', 'stop', 'reset', 'suspend'];

export default function Vms({ instanceId, snapshot, canAct, onChanged }: { instanceId: string; snapshot: Snapshot; canAct: boolean; onChanged: () => void }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const [q, setQ] = useState('');
  const [host, setHost] = useState('');
  const [open, setOpen] = useState<Vm | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<{ vm: Vm; act: Act } | null>(null);
  const op = useOperation(instanceId, onChanged);
  const hostName = (id: string) => snapshot.hosts.find((h) => h.id === id)?.name ?? id;
  const rows = snapshot.vms.filter((v) => !v.template && (!host || v.host === host) && (!q || v.name.toLowerCase().includes(q.toLowerCase())));

  const exec = (vm: Vm, act: Act) => { setConfirm(null); void op.run(() => send('POST', `${base(instanceId)}/vms/${enc(vm.id)}/power/${act}`)); };
  const btn = (vm: Vm, act: Act, show: boolean) => show && <Button key={act} disabled={!canAct || op.busy} onClick={() => (NEEDS_CONFIRM.includes(act) ? setConfirm({ vm, act }) : exec(vm, act))}>{t(`actions.${act}`)}</Button>;

  return (
    <HudPanel title={t('vm.title', { count: rows.length })}>
      <div className="flex flex-wrap gap-2 p-3">
        <input className={`${inputClass} w-48`} placeholder={t('vm.search')} aria-label={t('vm.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={inputClass} aria-label={t('create.host')} value={host} onChange={(e) => setHost(e.target.value)}><option value="">{t('vm.allHosts')}</option>{snapshot.hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        <Button className="ml-auto" variant="primary" disabled={!canAct || snapshot.hosts.length === 0} onClick={() => setCreating(true)}>{t('create.open')}</Button>
      </div>
      <div className="px-3 pb-2"><Status error={op.error} task={op.task} /></div>
      <div className="overflow-auto">
        <table className="w-full text-left text-sm" data-testid="vmware-vm-table">
          <thead className="hud-label"><tr><th className="p-2">{t('vm.name')}</th><th className="p-2">{t('vm.status')}</th><th className="p-2">{t('stats.cpu')}</th><th className="p-2">{t('stats.mem')}</th><th className="p-2">{t('vm.ip')}</th><th className="p-2">{t('stats.uptime')}</th><th className="p-2">{t('vm.actions')}</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="p-3 text-hud-muted">{t('none')}</td></tr>}
            {rows.map((v) => (
              <tr key={v.id} className="border-t border-hud-border/50">
                <td className="p-2"><button type="button" className="text-left hover:text-hud-primary" onClick={() => setOpen(v)}>{v.name}</button>
                  <p className="text-xs text-hud-muted">{hostName(v.host)}{v.guestOs ? ` · ${v.guestOs}` : ''}</p></td>
                <td className={`p-2 ${vmText[v.status]}`}>{t(`status.${v.status}`)}</td>
                <td className="p-2 tabular-nums">{v.cpus ?? '—'}{v.cpuPct !== null ? ` · ${v.cpuPct} %` : ''}</td>
                <td className="p-2 tabular-nums">{fmtBytes(v.memMb === null ? null : v.memMb * 1048576, t)}{v.memPct !== null ? ` · ${v.memPct} %` : ''}</td>
                <td className="p-2 text-hud-muted">{v.ip ?? '—'}</td>
                <td className="p-2 text-hud-muted">{fmtUptime(v.uptimeSec, t)}</td>
                <td className="flex flex-wrap gap-1 p-2">
                  {btn(v, 'start', v.status !== 'running')}
                  {btn(v, 'shutdown', v.status === 'running' && v.tools)}{btn(v, 'reboot', v.status === 'running' && v.tools)}
                  {btn(v, 'suspend', v.status === 'running')}{btn(v, 'reset', v.status === 'running')}{btn(v, 'stop', v.status !== 'stopped')}
                </td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {open && <VmDrawer key={open.id} instanceId={instanceId} vm={open} canAct={canAct} onClose={() => setOpen(null)} onChanged={onChanged} />}
      {creating && <CreateVmDialog instanceId={instanceId} hosts={snapshot.hosts} onClose={() => setCreating(false)} onDone={onChanged} />}
      {confirm && <ConfirmDialog title={t(`confirm.${confirm.act}.title`)} warning={t(`confirm.${confirm.act}.warning`, { name: confirm.vm.name })} confirmLabel={t(`actions.${confirm.act}`)} onConfirm={() => exec(confirm.vm, confirm.act)} onCancel={() => setConfirm(null)} />}
    </HudPanel>
  );
}
