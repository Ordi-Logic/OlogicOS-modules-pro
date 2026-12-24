import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass } from '@ologicos/sdk';
import { base, type CatalogPage, type PluginTarget } from './api';
import PluginFields from './PluginFields';
import { cleanLists, isObj, setAt, type Json, type Obj } from './pluginForm';

/** Paramètres d'un middleware de plugin : formulaire déduit de l'exemple ou JSON, en clair sauf les valeurs sensibles masquées « ******** » (conservées si inchangées). */
export default function PluginSettings({ id, target, busy, run, onClose }: { id: string; target: PluginTarget; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void>; onClose: (saved: boolean) => void }) {
  const { t } = useTranslation('mod:traefik');
  const { middleware, plugin, moduleName, exists } = target;
  const url = `${base(id)}/middlewares/${middleware}/plugin-config`;
  const [config, setConfig] = useState<Obj | null>(exists ? null : {});
  const [text, setText] = useState<string | null>(null); // non nul : mode JSON
  const [catalog, setCatalog] = useState<{ example: string; template: Json | undefined } | null>(moduleName ? null : { example: '', template: undefined });
  const [invalid, setInvalid] = useState(false);
  const [badFields, setBadFields] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (exists) void run(async () => setConfig((await apiFetch<{ config: Obj }>(url)).config));
  }, [exists, url, run]);
  // L'exemple est une aide : un catalogue injoignable ne doit pas empêcher de modifier les paramètres (JSON).
  useEffect(() => {
    if (!moduleName) return;
    apiFetch<CatalogPage>(`/api/modules/traefik/catalog?q=${encodeURIComponent(moduleName)}`)
      .then((r) => r.plugins.find((p) => p.moduleName === moduleName))
      .then((p) => setCatalog({ example: p?.example ?? '', template: (p?.template ?? undefined) as Json | undefined }))
      .catch(() => setCatalog({ example: '', template: undefined }));
  }, [moduleName]);

  const sample = catalog?.template;
  const ready = config !== null && catalog !== null;
  const hasForm = ready && Object.keys({ ...(isObj(sample) ? sample : {}), ...config }).length > 0;
  const jsonMode = text !== null || (ready && !hasForm);
  const json = text ?? JSON.stringify(config ?? {}, null, 2);
  const parse = (): Obj | null => { try { const v: unknown = JSON.parse(json); return isObj(v) ? v : null; } catch { return null; } };

  const switchMode = () => {
    if (text === null) { setText(JSON.stringify(cleanLists(config ?? {}, sample), null, 2)); setBadFields(new Set()); setInvalid(false); return; }
    const next = parse();
    if (!next) { setInvalid(true); return; }
    setConfig(next); setText(null); setInvalid(false);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const next = jsonMode ? parse() : cleanLists(config ?? {}, sample);
    if (!next || (!jsonMode && badFields.size)) { setInvalid(true); return; }
    setInvalid(false);
    void run(async () => { await apiFetch(url, { method: 'PUT', json: { plugin, config: next } }); onClose(true); });
  };

  return (
    <form onSubmit={save} className="space-y-2 border border-hud-accent p-3">
      <h3 className="font-semibold">{t('plugins.settingsTitle', { name: middleware })}</h3>
      <p className="text-xs text-hud-muted">{t('plugins.settingsHint')}</p>
      {ready && hasForm && <Button type="button" disabled={busy} onClick={switchMode}>{t(jsonMode ? 'plugins.formMode' : 'plugins.jsonMode')}</Button>}
      {!ready ? <p className="text-xs text-hud-muted">{t('plugins.loading')}</p> : jsonMode ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <textarea className={`${inputClass} font-mono text-xs`} rows={14} aria-label={t('workspace.config')} value={json} onChange={(e) => setText(e.target.value)} />
          {catalog.example && <div className="min-w-0 text-xs"><p className="text-hud-muted">{t('plugins.example')}</p><pre className="max-h-72 overflow-auto">{catalog.example}</pre></div>}
        </div>
      ) : (
        <>
          <p className="text-xs text-hud-muted">{t('plugins.formHint')}</p>
          <PluginFields sample={sample} value={config} onChange={(path, v) => setConfig((c) => setAt(c ?? {}, path, v))}
            onInvalid={(path, bad) => setBadFields((cur) => { const n = new Set(cur); if (bad) n.add(path); else n.delete(path); return n; })} />
        </>
      )}
      {invalid && <p role="alert" className="text-hud-danger">{t('errors.invalid_input', { field: t('workspace.config') })}</p>}
      <div className="flex gap-2"><Button type="submit" disabled={busy || !ready}>{t('workspace.save')}</Button><Button type="button" disabled={busy} onClick={() => onClose(false)}>{t('workspace.cancel')}</Button></div>
    </form>
  );
}
