import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, IconButton, inputClass, useConfirm } from '@ologicos/sdk';
import { base, type CatalogPage, type CatalogPlugin, type PluginList, type PluginTarget } from './api';
import PluginSettings from './PluginSettings';

const aliasOf = (moduleName: string) => (moduleName.split('/').pop() ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 50) || 'plugin';

/** Plugins installés et catalogue public. `run` : exécution avec gestion d'erreur de la fenêtre. */
export default function Plugins({ id, isAdmin, busy, run }: { id: string; isAdmin: boolean; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { confirm, dialog } = useConfirm();
  const { t } = useTranslation('mod:traefik');
  const [installed, setInstalled] = useState<PluginList | null>(null);
  const [catalog, setCatalog] = useState<CatalogPage | null>(null);
  const [query, setQuery] = useState('');
  const [versions, setVersions] = useState<Record<string, string>>({});

  const [editing, setEditing] = useState<PluginTarget | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => setInstalled(await apiFetch<PluginList>(`${base(id)}/plugins`)), [id]);
  const search = useCallback(async (q: string, page = 1) => setCatalog(await apiFetch<CatalogPage>(`/api/modules/traefik/catalog?q=${encodeURIComponent(q)}&page=${page}`)), []);
  useEffect(() => { void run(load); }, [run, load]);
  const supported = installed?.supported === true;
  useEffect(() => { if (isAdmin && supported) void run(() => search('')); }, [isAdmin, supported, run, search]);

  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => search(query)); };
  const install = async (p: CatalogPlugin, alias: string, version: string) => {
    if (!(await confirm({ message: t('plugins.confirmInstall', { name: p.displayName, version }) }))) return;
    void run(async () => { await apiFetch(`${base(id)}/plugins`, { method: 'POST', json: { moduleName: p.moduleName, version, alias } }); await load(); });
  };
  const remove = async (alias: string) => {
    if (!(await confirm({ message: t('plugins.confirmRemove', { name: alias }), danger: true }))) return;
    void run(async () => { await apiFetch(`${base(id)}/plugins/${alias}`, { method: 'DELETE' }); await load(); });
  };
  const pages = catalog ? Math.ceil(catalog.total / catalog.pageSize) : 0;

  return (
    <div className="space-y-6 pb-4">
      <p className="text-hud-warn">{t('plugins.warning')}</p>
      {installed && !installed.supported && <p className="text-hud-muted">{t(`errors.${installed.reason}`, { field: '' })}</p>}

      {editing && <PluginSettings key={editing.middleware} id={id} target={editing} busy={busy} run={run} onClose={(saved) => { setEditing(null); if (saved) void run(load); }} />}

      <section className="space-y-2">
        <h3 className="font-semibold">{t('plugins.installed')}</h3>
        {installed?.plugins.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-hud-muted"><tr>
                <th className="px-2 py-1">{t('workspace.name')}</th><th className="px-2 py-1">{t('plugins.module')}</th><th className="px-2 py-1">{t('plugins.version')}</th><th className="px-2 py-1">{t('plugins.state')}</th>
                {isAdmin && <th className="px-2 py-1 text-right">{t('workspace.actions')}</th>}
              </tr></thead>
              <tbody>{installed.plugins.map((p) => (
                <tr key={p.alias} className="border-t border-hud-border">
                  <td className="px-2 py-1 font-semibold">{p.alias}</td>
                  <td className="break-all px-2 py-1 text-xs text-hud-muted">{p.moduleName}</td>
                  <td className="px-2 py-1 text-xs">{p.version}</td>
                  <td className={`px-2 py-1 text-xs ${p.configured ? 'text-hud-ok' : 'text-hud-warn'}`}>{t(p.configured ? 'plugins.configured' : 'plugins.toConfigure')}</td>
                  {isAdmin && <td className="px-2 py-1"><div className="flex items-center justify-end gap-1">
                    <IconButton icon="edit" label={`${t('plugins.settings')} ${p.alias}`} disabled={busy} onClick={() => setEditing({ middleware: p.middleware ?? p.alias, plugin: p.alias, moduleName: p.moduleName, exists: !!p.middleware })} />
                    <IconButton icon="trash" label={`${t('workspace.delete')} ${p.alias}`} disabled={busy} onClick={() => remove(p.alias)} />
                  </div></td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="text-hud-muted">{t('workspace.none')}</p>}
      </section>

      {isAdmin && supported && (
        <section className="space-y-3">
          <h3 className="font-semibold">{t('plugins.catalog')}</h3>
          <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
            <input className={`${inputClass} min-w-[12rem] flex-1`} aria-label={t('plugins.search')} placeholder={t('plugins.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <Button type="submit" disabled={busy}>{t('plugins.searchButton')}</Button>
          </form>
          {catalog && (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-left text-sm">
                <thead className="text-xs uppercase text-hud-muted"><tr>
                  <th className="w-1/4 px-2 py-1">{t('workspace.name')}</th><th className="px-2 py-1">{t('plugins.description')}</th><th className="w-16 px-2 py-1">★</th><th className="w-32 px-2 py-1">{t('plugins.version')}</th><th className="w-44 px-2 py-1 text-right">{t('workspace.actions')}</th>
                </tr></thead>
                <tbody>{catalog.plugins.map((p) => {
                  const current = installed?.plugins.find((x) => x.moduleName === p.moduleName);
                  const version = versions[p.moduleName] ?? p.latestVersion;
                  const expanded = open === p.moduleName;
                  return (
                    <Fragment key={p.moduleName}>
                      <tr className="border-t border-hud-border">
                        <td className="px-2 py-1">
                          <button type="button" aria-expanded={expanded} className="flex w-full items-center gap-1 text-left" onClick={() => setOpen(expanded ? null : p.moduleName)}>
                            <span aria-hidden className="w-3 shrink-0 text-hud-accent">{expanded ? '▾' : '▸'}</span>
                            <span className="truncate font-semibold" title={p.displayName}>{p.displayName}</span>
                          </button>
                        </td>
                        <td className="truncate px-2 py-1 text-xs text-hud-muted" title={p.summary}>{p.summary}</td>
                        <td className="px-2 py-1 text-xs">{p.stars}</td>
                        <td className="px-2 py-1">
                          <select className={`${inputClass} w-full`} aria-label={`${t('plugins.version')} ${p.displayName}`} value={version} onChange={(e) => setVersions({ ...versions, [p.moduleName]: e.target.value })}>
                            {p.versions.map((v) => <option key={v} value={v}>{v}</option>)}
                          </select>
                        </td>
                        <td className="px-2 py-1 text-right">
                          <Button disabled={busy || current?.version === version} onClick={() => install(p, current?.alias ?? aliasOf(p.moduleName), version)}>
                            {t(current ? (current.version === version ? 'plugins.isInstalled' : 'plugins.changeVersion') : 'plugins.install')}
                          </Button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr><td colSpan={5} className="space-y-1 px-6 pb-2 text-xs">
                          <p className="text-hud-muted">{p.summary}</p>
                          <p className="break-all">{p.author} · <a className="underline" href={`https://${p.moduleName}`} target="_blank" rel="noreferrer">{p.moduleName}</a></p>
                          {p.example && <pre className="max-h-60 overflow-auto">{p.example}</pre>}
                        </td></tr>
                      )}
                    </Fragment>
                  );
                })}</tbody>
              </table>
            </div>
          )}
          {catalog && pages > 1 && (
            <div className="flex items-center gap-2 text-xs">
              <Button disabled={busy || catalog.page <= 1} onClick={() => void run(() => search(query, catalog.page - 1))}>{t('plugins.previous')}</Button>
              <span>{catalog.page} / {pages}</span>
              <Button disabled={busy || catalog.page >= pages} onClick={() => void run(() => search(query, catalog.page + 1))}>{t('plugins.next')}</Button>
            </div>
          )}
        </section>
      )}
      {dialog}
    </div>
  );
}
