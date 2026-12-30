import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, Button, inputClass } from '@ologicos/sdk';
import { base, download, useList, useSend } from '../useGrafana';
import { Cell, ListState, Row, Table, useDialog } from '../components/shared';

interface Dash { uid: string; title: string; folderUid: string | null; folder: string | null; tags: string[]; url: string | null }
interface Folder { uid: string; title: string }

export default function Dashboards({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t } = useTranslation('mod:grafana');
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const folders = useList<Folder>(instanceId, '/folders', 'folders');
  const list = useList<Dash>(instanceId, `/dashboards?${new URLSearchParams({ ...(query ? { query } : {}), ...(folder ? { folderUid: folder } : {}) })}`, 'dashboards');
  const { send, busy } = useSend(instanceId, list.reload);
  const dialog = useDialog(busy);
  const file = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState(false);

  const exportOne = async (d: Dash) => {
    const r = await send<{ export: { dashboard: unknown } }>('GET', `/dashboards/${d.uid}/export`);
    if (r) download(d.title, r.export.dashboard);
  };
  const exportAll = async () => {
    const r = await send<{ export: unknown }>('GET', '/dashboards/export');
    if (r) download('grafana-dashboards', r.export);
  };
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    let dashboard: unknown;
    setBad(false);
    try { dashboard = JSON.parse(await f.text()); } catch { setBad(true); return; }
    dialog.open({
      title: t('dashboards.import'), confirmLabel: t('dashboards.import'),
      fields: [
        { key: 'folderUid', label: t('col.folder'), type: 'select', optional: true, initial: folder, options: [{ value: '', label: t('dashboards.root') }, ...folders.items.map((x) => ({ value: x.uid, label: x.title }))] },
        { key: 'overwrite', label: t('dashboards.overwrite'), type: 'checkbox' },
      ],
      onSubmit: async (v) => !!(await send('POST', '/dashboards', { dashboard, overwrite: v.overwrite, ...(v.folderUid ? { folderUid: v.folderUid } : {}) })),
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <input className={`${inputClass} w-56`} type="search" aria-label={t('dashboards.search')} placeholder={t('dashboards.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className={`${inputClass} w-48`} aria-label={t('col.folder')} value={folder} onChange={(e) => setFolder(e.target.value)}>
          <option value="">{t('dashboards.allFolders')}</option>
          {folders.items.map((f) => <option key={f.uid} value={f.uid}>{f.title}</option>)}
        </select>
        <span className="ml-auto flex gap-2">
          <Button disabled={busy || !list.items.length} onClick={() => void exportAll()}>{t('dashboards.exportAll')}</Button>
          {canAct && <Button onClick={() => file.current?.click()}>{t('dashboards.import')}</Button>}
          <input ref={file} type="file" accept="application/json,.json" hidden data-testid="grafana-import" onChange={(e) => void pick(e)} />
        </span>
      </div>
      {bad && <p role="alert" className="text-sm text-hud-danger">{t('dashboards.badFile')}</p>}
      <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
      {list.items.length > 0 && (
        <Table head={[t('col.title'), t('col.folder'), t('col.tags'), '']}>
          {list.items.map((d) => (
            <Row key={d.uid}>
              <Cell>{d.url ? <a className="text-hud-accent underline" href={d.url} target="_blank" rel="noreferrer noopener">{d.title}</a> : d.title}</Cell>
              <Cell>{d.folder ?? t('dashboards.root')}</Cell>
              <Cell className="text-xs text-hud-muted">{d.tags.join(', ')}</Cell>
              <Cell className="flex justify-end gap-1">
                <Button onClick={() => void exportOne(d)}>{t('dashboards.export')}</Button>
                {canAct && <Button onClick={() => dialog.open({ title: t('delete'), warning: t('dashboards.deleteWarn', { name: d.title }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `/dashboards/${d.uid}`)) })}>{t('delete')}</Button>}
              </Cell>
            </Row>
          ))}
        </Table>
      )}
      {dialog.node}
    </div>
  );
}
