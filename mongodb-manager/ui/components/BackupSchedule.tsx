import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, apiFetch } from '@ologicos/sdk';
import { base, errText, useAction } from '../useMongo';

export interface Schedule { databases: string[]; intervalHours: number; keep: number; storage: string | null; path: string; verify?: boolean }

const field = 'rounded-md border border-hud-border bg-hud-surface px-2 py-1 text-sm text-hud-text';

export default function BackupSchedule({ instanceId, names, storages, schedule, writeEnabled, onSaved }: { writeEnabled?: boolean; instanceId: string; names: string[]; storages: { ref: string; name: string }[]; schedule: Schedule; onSaved: () => void }) {
  const { t } = useTranslation('mod:mongodb-manager');
  const [databases, setDatabases] = useState(schedule.databases);
  const [hours, setHours] = useState(String(schedule.intervalHours));
  const [keep, setKeep] = useState(String(schedule.keep));
  const [storage, setStorage] = useState(schedule.storage ?? '');
  const [path, setPath] = useState(schedule.path);
  const [verify, setVerify] = useState(schedule.verify === true);
  const [saved, setSaved] = useState(false);
  const { run, busy, error } = useAction();
  // Une base planifiée puis supprimée reste affichée pour pouvoir la décocher.
  const all = [...new Set([...names, ...databases])];
  const h = Number(hours); const k = Number(keep);
  const valid = Number.isInteger(h) && h >= 1 && h <= 720 && Number.isInteger(k) && k >= 1 && k <= 100 && (!databases.length || !!storage);

  const toggle = (name: string) => { setSaved(false); setDatabases((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name])); };
  const save = () => void run(() => apiFetch(`${base(instanceId)}/backup-schedule`, { method: 'PUT', json: { databases, intervalHours: h, keep: k, ...(storage ? { storage } : {}), path, ...(verify || schedule.verify ? { verify } : {}) } }), { success: true })
    .then((r) => { if (r !== undefined) { setSaved(true); onSaved(); } });

  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-hud-border p-3" data-testid="mongo-schedule">
      <legend className="px-1 text-sm text-hud-primary">{t('backups.schedule.title')}</legend>
      <p className="text-xs text-hud-muted">{t('backups.schedule.intro')}</p>
      <div className="flex flex-wrap gap-3">
        {all.map((n) => <label key={n} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={databases.includes(n)} onChange={() => toggle(n)} />{n}</label>)}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.schedule.every')}
          <input className={field} type="number" min={1} max={720} value={hours} onChange={(e) => { setHours(e.target.value); setSaved(false); }} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.schedule.keep')}
          <input className={field} type="number" min={1} max={100} value={keep} onChange={(e) => { setKeep(e.target.value); setSaved(false); }} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.storage')}
          <select className={field} value={storage} onChange={(e) => { setStorage(e.target.value); setSaved(false); }} data-testid="mongo-schedule-storage">
            <option value="">{t('backups.choose')}</option>
            {storages.map((s) => <option key={s.ref} value={s.ref}>{s.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.path')}
          <input className={field} value={path} placeholder="/" onChange={(e) => { setPath(e.target.value); setSaved(false); }} />
        </label>
        <Button disabled={!valid || busy} onClick={save}>{t('save')}</Button>
      </div>
      <label className="flex items-center gap-1 text-sm">
        <input type="checkbox" checked={verify} disabled={!writeEnabled && !verify} onChange={() => { setVerify(!verify); setSaved(false); }} data-testid="mongo-schedule-verify" />
        {t('backups.schedule.verify')}
      </label>
      {saved && <p role="status" className="text-sm text-hud-ok">{t(databases.length ? 'backups.schedule.saved' : 'backups.schedule.disabled')}</p>}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
    </fieldset>
  );
}
