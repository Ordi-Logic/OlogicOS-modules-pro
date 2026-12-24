import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiUpload, ApiError, Button, HudPanel, inputClass, Meter } from '@ologicos/sdk';
import { base, enc, errText, fmtBytes, type Snapshot } from '../useVmware';

export default function Storage({ instanceId, snapshot, canAct }: { instanceId: string; snapshot: Snapshot; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:vmware-esxi');
  const [target, setTarget] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const datastore = target || snapshot.datastores.find((d) => d.accessible)?.id || '';

  const upload = async () => {
    if (!file || !datastore) return;
    setResult(null); setProgress(0);
    try {
      const r = await apiUpload<{ path: string }>(`${base(instanceId)}/datastores/${enc(datastore)}/iso?name=${enc(file.name)}`, file, { onProgress: (sent, total) => setProgress(total ? Math.round((sent / total) * 100) : 0) });
      setResult({ ok: true, text: t('iso.done', { path: r.path }) });
    } catch (e) { setResult({ ok: false, text: errText(t, e instanceof ApiError ? e.message : 'error') }); }
    setProgress(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <HudPanel title={t('storage.title')}>
        <ul className="flex flex-col gap-2 p-3">
          {snapshot.datastores.map((d) => (
            <li key={d.id} className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
              <span>{d.name} <span className="text-hud-muted">{d.type}</span>{!d.accessible && <span className="ml-2 text-hud-danger">{t('storage.inaccessible')}</span>}</span>
              <Meter value={d.pct} label={d.name} display={`${fmtBytes(d.usedB, t)} / ${fmtBytes(d.totalB, t)}`} />
            </li>
          ))}
        </ul>
      </HudPanel>

      <HudPanel title={t('iso.title')}>
        <div className="flex flex-wrap items-center gap-2 p-3 text-sm">
          <select className={inputClass} aria-label={t('create.datastore')} value={datastore} onChange={(e) => setTarget(e.target.value)}>{snapshot.datastores.filter((d) => d.accessible).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <input type="file" accept=".iso" aria-label={t('iso.file')} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <Button disabled={!canAct || !file || !datastore || progress !== null} onClick={() => void upload()}>{t('iso.upload')}</Button>
          {progress !== null && <span role="status" className="text-hud-muted">{t('iso.progress', { pct: progress })}</span>}
          {result && <span role={result.ok ? 'status' : 'alert'} className={result.ok ? 'text-hud-ok' : 'text-hud-danger'}>{result.text}</span>}
        </div>
      </HudPanel>

      <HudPanel title={t('tasks.title')}>
        <table className="w-full text-left text-sm">
          <thead className="hud-label"><tr><th className="p-2">{t('tasks.op')}</th><th className="p-2">{t('tasks.target')}</th><th className="p-2">{t('tasks.user')}</th><th className="p-2">{t('tasks.state')}</th><th className="p-2">{t('tasks.started')}</th></tr></thead>
          <tbody>
            {snapshot.tasks.length === 0 && <tr><td colSpan={5} className="p-3 text-hud-muted">{t('none')}</td></tr>}
            {snapshot.tasks.map((k) => (
              <tr key={k.id} className="border-t border-hud-border/50">
                <td className="p-2">{k.op}</td><td className="p-2">{k.entityName ?? '—'}</td><td className="p-2 text-hud-muted">{k.user ?? '—'}</td>
                <td className={`p-2 ${k.state === 'error' ? 'text-hud-danger' : k.state === 'success' ? 'text-hud-ok' : 'text-hud-muted'}`}>{t(`tasks.states.${k.state}`, { defaultValue: k.state })}{k.error ? ` (${k.error})` : ''}</td>
                <td className="p-2 text-hud-muted">{k.startedAt ? new Date(k.startedAt).toLocaleString(i18n.language) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </HudPanel>
    </div>
  );
}
