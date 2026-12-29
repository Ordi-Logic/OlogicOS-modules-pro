import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass, useInstances } from '@ologicos/sdk';
import { base, codeOf, KIND_MODULE, type Kind, type Plan, type Step, type Target } from './api';

interface Guest { node: string; guestType: 'qemu' | 'lxc'; vmid: number; name: string }
interface Host { ip: string; mac: string | null; name: string }
const num = (v: string) => (v === '' ? null : Number(v));

/** Formulaire d'ajout d'une machine à une étape : type, instance, puis (selon le type) invité, nœud et réveil. */
function AddTarget({ instanceId, onAdd }: { instanceId: string; onAdd: (t: Target) => void }) {
  const { t } = useTranslation('mod:ups');
  const [kind, setKind] = useState<Kind>('linux');
  const [source, setSource] = useState('');
  const [guest, setGuest] = useState('');
  const [node, setNode] = useState('');
  const [scanner, setScanner] = useState('');
  const [ip, setIp] = useState('');
  const [guests, setGuests] = useState<Guest[]>([]);
  const [hosts, setHosts] = useState<Host[]>([]);
  const { data: sources = [] } = useInstances(KIND_MODULE[kind]);
  const { data: scanners = [] } = useInstances('network-scanner');
  const proxmox = kind === 'proxmox-guest' || kind === 'proxmox-node';

  useEffect(() => {
    setGuests([]); setGuest(''); setNode('');
    if (!proxmox || !source) return;
    void apiFetch<{ items: Guest[] }>(`${base(instanceId)}/guests/${source}`).then((r) => setGuests(r.items)).catch(() => undefined);
  }, [instanceId, source, proxmox]);
  useEffect(() => {
    setHosts([]); setIp('');
    if (!scanner) return;
    void apiFetch<{ items: Host[] }>(`${base(instanceId)}/hosts/${scanner}`).then((r) => setHosts(r.items)).catch(() => undefined);
  }, [instanceId, scanner]);

  const chosen = guests.find((g) => String(g.vmid) === guest);
  const name = sources.find((s) => s.id === source)?.name ?? '';
  const ready = !!source && (kind !== 'proxmox-guest' || !!chosen) && (kind !== 'proxmox-node' || !!node);
  const add = () => {
    const out: Target = { kind, instanceId: source, label: name };
    if (kind === 'linux') out.confirmName = name;
    if (kind === 'proxmox-node') { out.node = node; out.label = node; }
    if (chosen) Object.assign(out, { node: chosen.node, guestType: chosen.guestType, vmid: chosen.vmid, label: chosen.name });
    if (ip) Object.assign(out, { ip, scannerInstanceId: scanner });
    onAdd(out);
    setSource(''); setScanner(''); setIp('');
  };
  const select = (label: string, value: string, onChange: (v: string) => void, options: [string, string][]) => (
    <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs"><span className="text-hud-muted">{label}</span>
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );

  return (
    <div className="flex flex-wrap items-end gap-2">
      {select(t('plan.kind'), kind, (v) => { setKind((v || 'linux') as Kind); setSource(''); }, (Object.keys(KIND_MODULE) as Kind[]).map((k) => [k, t(`kind.${k}`)]))}
      {select(t('plan.source'), source, setSource, sources.map((s) => [s.id, s.name]))}
      {kind === 'proxmox-guest' && select(t('plan.guest'), guest, setGuest, guests.map((g) => [String(g.vmid), `${g.vmid} · ${g.name}`]))}
      {kind === 'proxmox-node' && select(t('plan.node'), node, setNode, [...new Set(guests.map((g) => g.node))].map((n) => [n, n]))}
      {kind !== 'proxmox-guest' && select(t('plan.scanner'), scanner, setScanner, scanners.map((s) => [s.id, s.name]))}
      {scanner && select(t('plan.host'), ip, setIp, hosts.filter((h) => h.mac).map((h) => [h.ip, `${h.name} (${h.ip})`]))}
      <Button disabled={!ready} onClick={add}>{t('plan.addTarget')}</Button>
    </div>
  );
}

export default function PlanEditor({ instanceId, plan, editable, onSaved }: { instanceId: string; plan: Plan; editable: boolean; onSaved: () => void }) {
  const { t } = useTranslation('mod:ups');
  const [draft, setDraft] = useState(plan);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!dirty) setDraft(plan); }, [plan, dirty]);
  const change = (next: Partial<Plan>) => { setDraft((d) => ({ ...d, ...next })); setDirty(true); };
  const steps = (fn: (s: Step[]) => Step[]) => change({ steps: fn(draft.steps) });
  const setStep = (i: number, next: Partial<Step>) => steps((all) => all.map((s, n) => (n === i ? { ...s, ...next } : s)));
  const move = (i: number, by: number) => steps((all) => { const out = [...all]; const [s] = out.splice(i, 1); out.splice(i + by, 0, s!); return out; });

  const save = async () => {
    setError(null);
    try {
      const { triggers, wake, steps: list } = draft;
      await apiFetch(`${base(instanceId)}/plan`, { method: 'PUT', json: { triggers, wake, steps: list } });
      setDirty(false);
      onSaved();
    } catch (e) { setError(codeOf(e)); }
  };
  const number = (label: string, value: number | null, onChange: (v: number | null) => void) => (
    <label className="flex flex-col gap-1 text-xs"><span className="text-hud-muted">{label}</span>
      <input type="number" min={0} className={inputClass} disabled={!editable} value={value ?? ''} onChange={(e) => onChange(num(e.target.value))} />
    </label>
  );
  const trigger = (next: Partial<Plan['triggers']>) => change({ triggers: { ...draft.triggers, ...next } });
  const wake = (next: Partial<Plan['wake']>) => change({ wake: { ...draft.wake, ...next } });

  return (
    <section className="flex flex-col gap-3 text-sm">
      <h3 className="font-semibold text-hud-primary">{t('plan.title')}</h3>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {number(t('plan.onBatterySec'), draft.triggers.onBatterySec, (v) => trigger({ onBatterySec: v }))}
        {number(t('plan.runtimeBelowSec'), draft.triggers.runtimeBelowSec, (v) => trigger({ runtimeBelowSec: v }))}
        {number(t('plan.chargeBelow'), draft.triggers.chargeBelow, (v) => trigger({ chargeBelow: v }))}
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={!editable} checked={draft.triggers.lowBattery} onChange={(e) => trigger({ lowBattery: e.target.checked })} />{t('plan.lowBattery')}</label>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={!editable} checked={draft.wake.enabled} onChange={(e) => wake({ enabled: e.target.checked })} />{t('plan.wake')}</label>
      {draft.wake.enabled && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {number(t('plan.minCharge'), draft.wake.minCharge, (v) => wake({ minCharge: v ?? 0 }))}
          {number(t('plan.stableSec'), draft.wake.stableSec, (v) => wake({ stableSec: v ?? 0 }))}
        </div>
      )}
      <ol className="flex flex-col gap-2">
        {draft.steps.map((s, i) => (
          <li key={s.id ?? i} className="flex flex-col gap-2 border border-hud-border bg-hud-surface p-3">
            <div className="flex flex-wrap items-end gap-2">
              <span className="font-semibold">{t('plan.step', { n: i + 1 })}</span>
              {number(t('plan.timeoutSec'), s.timeoutSec, (v) => setStep(i, { timeoutSec: v ?? 0 }))}
              {editable && (
                <span className="ml-auto flex gap-1">
                  <Button disabled={i === 0} onClick={() => move(i, -1)}>{t('plan.up')}</Button>
                  <Button disabled={i === draft.steps.length - 1} onClick={() => move(i, 1)}>{t('plan.down')}</Button>
                  <Button onClick={() => steps((all) => all.filter((_, n) => n !== i))}>{t('plan.remove')}</Button>
                </span>
              )}
            </div>
            <ul className="flex flex-col gap-1">
              {s.targets.map((target, n) => (
                <li key={target.id ?? n} className="flex items-center gap-2 text-xs">
                  <span>{target.label}</span>
                  <span className="text-hud-muted">{t(`kind.${target.kind}`)}{target.ip ? ` · ${target.ip}` : ''}</span>
                  {editable && <Button className="ml-auto" onClick={() => setStep(i, { targets: s.targets.filter((_, x) => x !== n) })}>{t('plan.remove')}</Button>}
                </li>
              ))}
            </ul>
            {editable && <AddTarget instanceId={instanceId} onAdd={(target) => setStep(i, { targets: [...s.targets, target] })} />}
          </li>
        ))}
      </ol>
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => steps((all) => [...all, { timeoutSec: 180, targets: [] }])}>{t('plan.addStep')}</Button>
          <Button variant="primary" disabled={!dirty} onClick={() => void save()}>{t('plan.save')}</Button>
          {dirty && <span className="text-xs text-hud-warn">{t('plan.disarmsOnSave')}</span>}
          {error && <span role="alert" className="text-hud-danger">{t(`errors.${error}`, { defaultValue: error })}</span>}
        </div>
      )}
    </section>
  );
}
