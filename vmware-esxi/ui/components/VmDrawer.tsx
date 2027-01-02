import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog, apiFetch, ApiError, Button, inputClass, useAuthRole } from '@ologicos/sdk';
import { base, enc, errText, send, useOperation, type Vm, type VmDetail } from '../useVmware';
import Status from './Status';

type Confirm = { title: string; warning: string; label: string; expect?: string; run: () => void };

export default function VmDrawer({ instanceId, vm, canAct, onClose, onChanged }: { instanceId: string; vm: Vm; canAct: boolean; onClose: () => void; onChanged: () => void }) {
  const { t, i18n } = useTranslation('mod:vmware-esxi');
  const isAdmin = useAuthRole(['admin']);
  const [detail, setDetail] = useState<VmDetail | null>(null);
  const [options, setOptions] = useState<{ networks: string[] }>({ networks: [] });
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [edit, setEdit] = useState({ cpus: '', memoryMiB: '', notes: '' });
  const [snap, setSnap] = useState('');
  const [disk, setDisk] = useState('20');
  const [network, setNetwork] = useState('');
  const [iso, setIso] = useState('');
  const url = `${base(instanceId)}/vms/${enc(vm.id)}`;

  const load = useCallback(async () => {
    try {
      const d = await apiFetch<VmDetail>(url);
      setDetail(d); setError(null);
      setEdit({ cpus: String(d.cpus ?? ''), memoryMiB: String(d.memoryMiB ?? ''), notes: d.notes });
    } catch (e) { setError(e instanceof ApiError ? e.message : 'error'); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!canAct) return;
    apiFetch<{ networks: string[] }>(`${base(instanceId)}/hosts/${enc(vm.host)}/create-options`).then(setOptions).catch(() => undefined);
  }, [instanceId, vm.host, canAct]);

  const op = useOperation(instanceId, () => { void load(); onChanged(); });
  const act = (method: 'POST' | 'PUT' | 'DELETE', path: string, json?: unknown) => void op.run(() => send(method, `${url}${path}`, json));
  const off = !canAct || op.busy;
  const net = network || options.networks[0] || '';
  const ask = (c: Confirm) => setConfirm(c);

  return (
    <aside role="dialog" aria-label={vm.name} className="fixed inset-y-0 right-0 z-40 flex w-full max-w-xl flex-col gap-4 overflow-auto border-l border-hud-accent bg-hud-surface p-4 shadow-hud-glow">
      <div className="flex items-center justify-between gap-2"><h3 className="truncate text-hud-primary">{vm.name}</h3><Button onClick={onClose}>{t('close')}</Button></div>
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      <Status error={op.error} task={op.task} />
      {detail && <>
        <section className="flex flex-col gap-2">
          <h4 className="hud-label">{t('drawer.settings')}</h4>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('create.cpus')}</span><input className={inputClass} type="number" min={1} value={edit.cpus} onChange={(e) => setEdit({ ...edit, cpus: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('create.memoryMiB')}</span><input className={inputClass} type="number" min={4} step={4} value={edit.memoryMiB} onChange={(e) => setEdit({ ...edit, memoryMiB: e.target.value })} /></label>
          </div>
          <label className="flex flex-col gap-1 text-sm"><span className="hud-label">{t('drawer.notes')}</span><textarea className={inputClass} rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
          <Button disabled={off} onClick={() => act('PUT', '/config', { cpus: Number(edit.cpus), memoryMiB: Number(edit.memoryMiB), notes: edit.notes })}>{t('save')}</Button>
        </section>

        <section className="flex flex-col gap-2" data-testid="vmware-disks">
          <h4 className="hud-label">{t('drawer.disks')}</h4>
          {detail.disks.map((d) => (
            <DiskRow key={d.key} disk={d} disabled={off}
              onGrow={(sizeGiB) => act('PUT', `/disks/${d.key}`, { sizeGiB })}
              onDetach={() => ask({ title: t('confirm.detach.title'), warning: t('confirm.detach.warning', { name: d.label }), label: t('drawer.detach'), run: () => act('DELETE', `/disks/${d.key}`) })}
              onDestroy={() => ask({ title: t('confirm.destroyDisk.title'), warning: t('confirm.destroyDisk.warning', { name: d.label }), label: t('drawer.destroy'), expect: vm.name, run: () => act('DELETE', `/disks/${d.key}?destroy=true`) })} />
          ))}
          <div className="flex gap-2">
            <input className={`${inputClass} w-28`} type="number" min={1} aria-label={t('create.diskGiB')} value={disk} onChange={(e) => setDisk(e.target.value)} />
            <Button disabled={off} onClick={() => act('POST', '/disks', { sizeGiB: Number(disk) })}>{t('drawer.addDisk')}</Button>
          </div>
        </section>

        <section className="flex flex-col gap-2" data-testid="vmware-nics">
          <h4 className="hud-label">{t('drawer.nics')}</h4>
          {detail.nics.map((n) => (
            <div key={n.key} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{n.label} · {n.adapter} · {n.mac}</span>
              <select className={inputClass} aria-label={t('create.network')} disabled={off} value={n.network ?? ''} onChange={(e) => act('PUT', `/nics/${n.key}`, { network: e.target.value })}>
                {[...new Set([n.network ?? '', ...options.networks])].map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
              <Button disabled={off} onClick={() => act('PUT', `/nics/${n.key}`, { connected: !n.connected })}>{t(n.connected ? 'drawer.disconnect' : 'drawer.connect')}</Button>
              <Button disabled={off} onClick={() => ask({ title: t('confirm.removeNic.title'), warning: t('confirm.removeNic.warning', { name: n.label }), label: t('drawer.remove'), run: () => act('DELETE', `/nics/${n.key}`) })}>{t('drawer.remove')}</Button>
            </div>
          ))}
          <div className="flex gap-2">
            <select className={inputClass} aria-label={t('drawer.newNicNetwork')} value={net} onChange={(e) => setNetwork(e.target.value)}>{options.networks.map((x) => <option key={x}>{x}</option>)}</select>
            <Button disabled={off || !net} onClick={() => act('POST', '/nics', { network: net })}>{t('drawer.addNic')}</Button>
          </div>
        </section>

        {detail.cdroms.length > 0 && (
          <section className="flex flex-col gap-2">
            <h4 className="hud-label">{t('drawer.cdrom')}</h4>
            <p className="text-sm text-hud-muted">{detail.cdroms[0].iso ?? t('create.noIso')}</p>
            <div className="flex gap-2">
              <input className={`${inputClass} flex-1`} aria-label={t('drawer.isoPath')} placeholder="[datastore1] iso/image.iso" value={iso} onChange={(e) => setIso(e.target.value)} />
              <Button disabled={off || !iso.trim()} onClick={() => act('PUT', '/cdrom', { iso: iso.trim() })}>{t('drawer.insert')}</Button>
              <Button disabled={off} onClick={() => act('PUT', '/cdrom', { iso: null })}>{t('drawer.eject')}</Button>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h4 className="hud-label">{t('drawer.snapshots')}</h4>
          {detail.snapshots.length === 0 && <p className="text-sm text-hud-muted">{t('none')}</p>}
          {detail.snapshots.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 text-sm" style={{ paddingLeft: `${s.depth * 12}px` }}>
              <span className="min-w-0 flex-1 truncate">{s.name}{s.createdAt ? ` · ${new Date(s.createdAt).toLocaleString(i18n.language)}` : ''}</span>
              <Button disabled={off} onClick={() => ask({ title: t('confirm.revert.title'), warning: t('confirm.revert.warning', { name: s.name }), label: t('drawer.revert'), run: () => act('POST', `/snapshots/${enc(s.id)}/revert`) })}>{t('drawer.revert')}</Button>
              <Button disabled={off} onClick={() => ask({ title: t('confirm.removeSnapshot.title'), warning: t('confirm.removeSnapshot.warning', { name: s.name }), label: t('drawer.remove'), run: () => act('DELETE', `/snapshots/${enc(s.id)}`) })}>{t('drawer.remove')}</Button>
            </div>
          ))}
          <div className="flex gap-2">
            <input className={`${inputClass} flex-1`} aria-label={t('drawer.snapshotName')} placeholder={t('drawer.snapshotName')} maxLength={80} value={snap} onChange={(e) => setSnap(e.target.value)} />
            <Button disabled={off || !snap.trim()} onClick={() => { act('POST', '/snapshots', { name: snap.trim() }); setSnap(''); }}>{t('drawer.takeSnapshot')}</Button>
          </div>
        </section>

        {isAdmin && (
          <Button disabled={op.busy || detail.power !== 'poweredOff'} onClick={() => ask({ title: t('confirm.delete.title'), warning: t('confirm.delete.warning', { name: detail.name }), label: t('drawer.delete'), expect: detail.name, run: () => act('DELETE', `?confirmName=${enc(detail.name)}`) })}>{t('drawer.delete')}</Button>
        )}
      </>}
      {confirm && <ConfirmDialog title={confirm.title} warning={confirm.warning} confirmLabel={confirm.label} expect={confirm.expect} expectLabel={t('confirm.type', { name: confirm.expect })} expectName={t('confirm.typeLabel')} busy={op.busy} onCancel={() => setConfirm(null)} onConfirm={() => { confirm.run(); setConfirm(null); }} />}
    </aside>
  );
}

function DiskRow({ disk, disabled, onGrow, onDetach, onDestroy }: { disk: VmDetail['disks'][number]; disabled: boolean; onGrow: (gib: number) => void; onDetach: () => void; onDestroy: () => void }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const [size, setSize] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-0 flex-1 truncate" title={disk.file ?? ''}>{disk.label} · {disk.sizeGiB} {t('unit.gb')}{disk.thin ? ` · ${t('diskMode.thin')}` : ''}</span>
      <input className={`${inputClass} w-24`} type="number" min={Math.ceil(disk.sizeGiB) + 1} aria-label={t('drawer.newSize', { name: disk.label })} value={size} onChange={(e) => setSize(e.target.value)} />
      <Button disabled={disabled || !(Number(size) > disk.sizeGiB)} onClick={() => { onGrow(Number(size)); setSize(''); }}>{t('drawer.grow')}</Button>
      <Button disabled={disabled} onClick={onDetach}>{t('drawer.detach')}</Button>
      <Button disabled={disabled} onClick={onDestroy}>{t('drawer.destroy')}</Button>
    </div>
  );
}
