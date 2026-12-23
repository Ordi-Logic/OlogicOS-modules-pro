import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button } from '@ologicos/sdk';
import { appBase, errCode, errText, useOperation, type App } from '../api';
import OpOutput from '../OpOutput';

/** Par projet : montage dans le gestionnaire de fichiers et réinstallation des dépendances. */
export default function Mounts({ instanceId, apps, mountSupported, onChanged }: { instanceId: string; apps: App[]; mountSupported: boolean; onChanged: () => void }) {
  const { t } = useTranslation('mod:nodejs-pm2');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { op, start, running } = useOperation(instanceId, onChanged);

  const toggle = async (app: string, enabled: boolean) => {
    setBusy(true); setErr(null);
    try { await apiFetch(`${appBase(instanceId, app)}/mount`, { method: 'PUT', json: { enabled } }); }
    catch (e) { setErr(errCode(e)); }
    setBusy(false); onChanged();
  };
  const install = async (app: string) => {
    setErr(null);
    try { start((await apiFetch<{ operationId: string }>(`${appBase(instanceId, app)}/install`, { method: 'POST', json: {} })).operationId); }
    catch (e) { setErr(errCode(e)); }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="pm-mounts">
      <h3 className="hud-label">{t('files.title')}</h3>
      <p className="text-xs text-hud-muted">{t(mountSupported ? 'files.hint' : 'errors.mount_unsupported')}</p>
      <ul className="flex flex-col gap-1 text-sm">{apps.map((a) => (
        <li key={a.name} className="flex flex-wrap items-center gap-3">
          <span className="min-w-32 font-mono">{a.name}</span>
          <label className="flex items-center gap-2"><input type="checkbox" data-testid={`pm-mount-${a.name}`} checked={!!a.mounted} disabled={!mountSupported || busy || (!a.current && !a.mounted)} onChange={(e) => void toggle(a.name, e.target.checked)} />{t('files.mount')}</label>
          <Button className="px-2 py-0.5 text-xs" disabled={running || !a.current} onClick={() => void install(a.name)}>{t('files.install')}</Button>
        </li>))}</ul>
      {err && <p role="alert" className="text-sm text-hud-danger">{errText(t, err)}</p>}
      <OpOutput op={op} />
    </div>
  );
}
