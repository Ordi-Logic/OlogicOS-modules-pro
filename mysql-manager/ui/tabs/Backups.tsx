import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, apiFetch } from '@ologicos/sdk';
import BackupSchedule, { type Schedule } from '../components/BackupSchedule';
import { base, errText, fmtBytes, post, useAction } from '../useMysql';

interface Backup { backupId: string; status: string; database: string; path?: string; bytes?: number; error?: string; pruned?: boolean; createdAt: string }
interface Data { backups: Backup[]; storages: { ref: string; name: string }[]; defaultStorage: string | null; defaultPath: string; schedule?: Schedule }

const SYSTEM = /^(information_schema|performance_schema|sys)$/i;
const POLL_MS = 3000;
const field = 'rounded-md border border-hud-border bg-hud-surface px-2 py-1 text-sm text-hud-text';
const color: Record<string, string> = { done: 'text-hud-ok', failed: 'text-hud-danger', interrupted: 'text-hud-warn' };

export default function Backups({ instanceId, databases }: { instanceId: string; databases: string[] }) {
  const { t, i18n } = useTranslation('mod:mysql-manager');
  const names = databases.filter((n) => !SYSTEM.test(n));
  const [database, setDatabase] = useState('');
  const [storage, setStorage] = useState('');
  const [path, setPath] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState(false);
  const { run, busy, error } = useAction();
  const db = names.includes(database) ? database : names[0] ?? '';
  const fallback = data?.storages?.find((s) => s.ref === data.defaultStorage || s.name === data.defaultStorage)?.ref ?? '';
  const target = storage || fallback;

  const load = useCallback(async () => {
    try { setData(await apiFetch<Data>(`${base(instanceId)}/backups`)); setLoadError(false); } catch { setLoadError(true); }
  }, [instanceId]);
  useEffect(() => { void load(); }, [load]);
  // Suivi tant qu'une sauvegarde est en file ou en cours.
  useEffect(() => {
    if (!data?.backups?.some((b) => b.status === 'queued' || b.status === 'running')) return;
    const timer = setTimeout(() => void load(), POLL_MS);
    return () => clearTimeout(timer);
  }, [data, load]);

  const start = () => void run(() => post(`${base(instanceId)}/backups`, { database: db, storage: target, ...(path ? { path } : {}) })).then(load);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-hud-muted">{t('backups.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.database')}
          <select className={field} value={db} onChange={(e) => setDatabase(e.target.value)} data-testid="my-backup-database">
            {names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.storage')}
          <select className={field} value={target} onChange={(e) => setStorage(e.target.value)} data-testid="my-backup-storage">
            <option value="">{t('backups.choose')}</option>
            {data?.storages?.map((s) => <option key={s.ref} value={s.ref}>{s.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-hud-muted">{t('backups.path')}
          <input className={field} value={path} placeholder={data?.defaultPath || '/'} onChange={(e) => setPath(e.target.value)} data-testid="my-backup-path" />
        </label>
        <Button disabled={!db || !target || busy} onClick={start}>{t('backups.run')}</Button>
      </div>
      {data && !data.storages?.length && <p role="alert" className="text-sm text-hud-warn">{t('backups.noStorage')}</p>}
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      {loadError && <p role="alert" className="text-sm text-hud-danger">{t('loadError')}</p>}
      {data?.schedule && <BackupSchedule instanceId={instanceId} names={names} storages={data.storages ?? []} schedule={data.schedule} onSaved={() => void load()} />}
      {data && !data.backups?.length && <p className="text-sm text-hud-muted">{t('backups.none')}</p>}
      {!!data?.backups?.length && (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-hud-muted"><th className="py-1.5 pr-3">{t('backups.date')}</th><th className="pr-3">{t('backups.database')}</th><th className="pr-3">{t('backups.status')}</th><th>{t('backups.file')}</th></tr></thead>
          <tbody>
            {data.backups.map((b) => (
              <tr key={b.backupId} className="border-t border-hud-border">
                <td className="py-1.5 pr-3">{new Date(b.createdAt).toLocaleString(i18n.language)}</td>
                <td className="pr-3">{b.database}</td>
                <td className={`pr-3 ${color[b.status] ?? 'text-hud-muted'}`}>{t(`backups.state.${b.status}`)}{b.error ? ` : ${errText(t, b.error)}` : ''}</td>
                <td className="break-all">{b.path ?? '—'}{b.bytes != null ? ` (${fmtBytes(b.bytes, t)})` : ''}{b.pruned ? ` · ${t('backups.pruned')}` : ''}</td>
              </tr>))}
          </tbody>
        </table>)}
    </div>
  );
}
