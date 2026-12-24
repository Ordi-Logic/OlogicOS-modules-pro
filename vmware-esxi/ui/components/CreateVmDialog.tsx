import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, inputClass } from '@ologicos/sdk';
import { base, enc, errText, fmtBytes, send, useOperation, type CreateOptions, type Host } from '../useVmware';
import Field from './Field';
import Status from './Status';

const INITIAL = { name: '', datastore: '', network: '', guestId: 'otherGuest64', firmware: 'bios', cpus: '2', memoryMiB: '2048', diskGiB: '20', diskMode: 'thin', adapter: 'vmxnet3', scsi: 'lsisas', iso: '', start: false };

export default function CreateVmDialog({ instanceId, hosts, onClose, onDone }: { instanceId: string; hosts: Host[]; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation('mod:vmware-esxi');
  const online = hosts.filter((h) => h.connection === 'connected');
  const [host, setHost] = useState(online[0]?.id ?? '');
  const [form, setForm] = useState(INITIAL);
  const [options, setOptions] = useState<CreateOptions | null>(null);
  const [isos, setIsos] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const op = useOperation(instanceId, onDone);
  const set = <K extends keyof typeof INITIAL>(k: K, v: (typeof INITIAL)[K]) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    let alive = true;
    setOptions(null); setLoadError(null);
    if (!host) return undefined;
    apiFetch<CreateOptions>(`${base(instanceId)}/hosts/${enc(host)}/create-options`)
      .then((o) => {
        if (!alive) return;
        setOptions(o);
        setForm((f) => ({ ...f, datastore: o.datastores[0]?.id ?? '', network: o.networks[0] ?? '', iso: '' }));
      })
      .catch((e) => { if (alive) setLoadError(e instanceof ApiError ? e.message : 'error'); });
    return () => { alive = false; };
  }, [instanceId, host]);

  useEffect(() => {
    let alive = true;
    setIsos([]);
    if (!form.datastore) return undefined;
    apiFetch<{ isos: string[] }>(`${base(instanceId)}/datastores/${enc(form.datastore)}/isos`)
      .then((r) => { if (alive) setIsos(r.isos); }).catch(() => undefined);
    return () => { alive = false; };
  }, [instanceId, form.datastore]);

  const invalid = !form.name.trim() || !host || !form.datastore;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid) return;
    const r = await op.run(() => send<{ task?: string }>('POST', `${base(instanceId)}/vms`, {
      name: form.name.trim(), host, datastore: form.datastore, guestId: form.guestId, firmware: form.firmware, adapter: form.adapter, scsi: form.scsi, diskMode: form.diskMode,
      cpus: Number(form.cpus), memoryMiB: Number(form.memoryMiB), diskGiB: Number(form.diskGiB), start: form.start,
      ...(form.network ? { network: form.network } : {}), ...(form.iso ? { iso: form.iso } : {}),
    }));
    if (r) setSent(true);
  };

  const select = (k: 'datastore' | 'network' | 'guestId' | 'firmware' | 'diskMode' | 'adapter' | 'scsi' | 'iso', label: string, list: { value: string; text: string }[]) => (
    <Field label={label}><select className={inputClass} aria-label={label} value={form[k]} onChange={(e) => set(k, e.target.value)}>{list.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}</select></Field>
  );
  const number = (k: 'cpus' | 'memoryMiB' | 'diskGiB', min: number) => (
    <Field label={t(`create.${k}`)}><input className={inputClass} type="number" min={min} step={k === 'memoryMiB' ? 4 : 1} aria-label={t(`create.${k}`)} value={form[k]} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  const same = (l: string[]) => l.map((v) => ({ value: v, text: v }));

  return (
    <div role="dialog" aria-modal="true" aria-label={t('create.title')} className="fixed inset-0 z-50 flex items-center justify-center bg-hud-bg/70 p-4">
      <form onSubmit={(e) => void submit(e)} className="flex max-h-full w-full max-w-2xl flex-col gap-3 overflow-auto rounded-md border border-hud-accent bg-hud-surface p-4 shadow-hud-glow">
        <h3 className="text-hud-primary">{t('create.title')}</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t('create.name')}><input className={inputClass} aria-label={t('create.name')} maxLength={80} value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label={t('create.host')}><select className={inputClass} aria-label={t('create.host')} value={host} onChange={(e) => setHost(e.target.value)}>{online.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></Field>
          {select('datastore', t('create.datastore'), (options?.datastores ?? []).map((d) => ({ value: d.id, text: `${d.name} (${fmtBytes(d.freeB, t)})` })))}
          {select('network', t('create.network'), [{ value: '', text: t('create.noNetwork') }, ...same(options?.networks ?? [])])}
          {select('guestId', t('create.guestId'), same(options?.guestIds ?? [form.guestId]))}
          {select('firmware', t('create.firmware'), [{ value: 'bios', text: 'BIOS' }, { value: 'efi', text: 'UEFI' }])}
          {number('cpus', 1)}{number('memoryMiB', 4)}{number('diskGiB', 1)}
          {select('diskMode', t('create.diskMode'), (options?.diskModes ?? [form.diskMode]).map((v) => ({ value: v, text: t(`diskMode.${v}`) })))}
          {select('adapter', t('create.adapter'), same(options?.adapters ?? [form.adapter]))}
          {select('scsi', t('create.scsi'), [{ value: 'lsisas', text: 'LSI Logic SAS' }, { value: 'pvscsi', text: 'VMware Paravirtual' }, { value: 'lsi', text: 'LSI Logic Parallel' }])}
          {select('iso', t('create.iso'), [{ value: '', text: t('create.noIso') }, ...same(isos)])}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.start} onChange={(e) => set('start', e.target.checked)} />{t('create.start')}</label>
        {loadError && <p role="alert" className="text-sm text-hud-danger">{errText(t, loadError)}</p>}
        <Status error={op.error} task={op.task} />
        {sent && !op.task && !op.error && <p role="status" className="text-sm text-hud-ok">{t('create.done')}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>{t('close')}</Button>
          <Button type="submit" variant="primary" disabled={invalid || op.busy || sent}>{t('create.submit')}</Button>
        </div>
      </form>
    </div>
  );
}
