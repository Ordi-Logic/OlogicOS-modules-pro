import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import { useList, useSend } from '../useGrafana';
import { Cell, ListState, Row, Section, Table, useDialog } from '../components/shared';
import Datasources from './Datasources';
import Users from './Users';
import Accounts from './Accounts';

interface Org { id: number; name: string }
interface Plugin { id: string; name: string; type: string; version: string | null; hasUpdate: boolean; core: boolean }

function Orgs({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:grafana');
  const list = useList<Org>(instanceId, '/orgs', 'orgs');
  const { send, busy } = useSend(instanceId, list.reload);
  const dialog = useDialog(busy);
  return (
    <Section title={t('admin.orgs')} actions={<Button onClick={() => dialog.open({ title: t('admin.newOrg'), confirmLabel: t('add'), fields: [{ key: 'name', label: t('col.name') }], onSubmit: async (v) => !!(await send('POST', '/orgs', v)) })}>{t('admin.newOrg')}</Button>}>
      <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
      <ul className="text-sm">
        {list.items.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1">
            <span>{o.name}</span>
            <span className="flex gap-1">
              <Button onClick={() => dialog.open({ title: t('edit'), confirmLabel: t('save'), fields: [{ key: 'name', label: t('col.name'), initial: o.name }], onSubmit: async (v) => !!(await send('PUT', `/orgs/${o.id}`, v)) })}>{t('edit')}</Button>
              <Button onClick={() => dialog.open({ title: t('delete'), warning: t('admin.orgWarn', { name: o.name }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `/orgs/${o.id}`)) })}>{t('delete')}</Button>
            </span>
          </li>
        ))}
      </ul>
      {dialog.node}
    </Section>
  );
}

function Plugins({ instanceId, adminConfigured }: { instanceId: string; adminConfigured: boolean }) {
  const { t } = useTranslation('mod:grafana');
  const list = useList<Plugin>(instanceId, '/plugins', 'plugins');
  const { send, busy } = useSend(instanceId, list.reload);
  const dialog = useDialog(busy);
  const [showCore, setShowCore] = useState(false);
  const shown = list.items.filter((p) => showCore || !p.core);
  return (
    <Section title={t('admin.plugins')} actions={(
      <>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showCore} onChange={(e) => setShowCore(e.target.checked)} />{t('admin.showCore')}</label>
        {adminConfigured && <Button onClick={() => dialog.open({ title: t('admin.install'), confirmLabel: t('admin.install'), fields: [{ key: 'pluginId', label: t('admin.pluginId') }, { key: 'version', label: t('overview.version'), optional: true }], onSubmit: async (v) => !!(await send('POST', `/plugins/${encodeURIComponent(String(v.pluginId))}/install`, v.version ? { version: v.version } : {})) })}>{t('admin.install')}</Button>}
      </>
    )}>
      {!adminConfigured && <p className="text-sm text-hud-muted">{t('admin.needAdmin')}</p>}
      <ListState loading={list.loading} error={list.error} empty={!shown.length} />
      {shown.length > 0 && (
        <Table head={[t('col.name'), t('admin.dsType'), t('overview.version'), '']}>
          {shown.map((p) => (
            <Row key={p.id}>
              <Cell>{p.name}<span className="ml-2 text-xs text-hud-muted">{p.id}</span></Cell><Cell>{p.type}</Cell>
              <Cell>{p.version ?? '—'}{p.hasUpdate && <span className="ml-2 text-xs text-hud-warn">{t('admin.update')}</span>}</Cell>
              <Cell className="text-right">{adminConfigured && !p.core && <Button onClick={() => dialog.open({ title: t('admin.uninstall'), warning: t('admin.deleteWarn', { name: p.name }), confirmLabel: t('admin.uninstall'), onSubmit: async () => !!(await send('POST', `/plugins/${p.id}/uninstall`)) })}>{t('admin.uninstall')}</Button>}</Cell>
            </Row>
          ))}
        </Table>
      )}
      {dialog.node}
    </Section>
  );
}

const SECTIONS = ['datasources', 'users', 'accounts', 'orgs', 'plugins'] as const;

export default function Admin({ instanceId, adminConfigured }: { instanceId: string; adminConfigured: boolean }) {
  const { t } = useTranslation('mod:grafana');
  const [section, setSection] = useState<(typeof SECTIONS)[number]>('datasources');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">{SECTIONS.map((k) => <Button key={k} variant={section === k ? 'primary' : 'ghost'} aria-pressed={section === k} onClick={() => setSection(k)}>{t(`admin.${k}`)}</Button>)}</div>
      {section === 'datasources' && <Datasources instanceId={instanceId} />}
      {section === 'users' && <Users instanceId={instanceId} adminConfigured={adminConfigured} />}
      {section === 'accounts' && <Accounts instanceId={instanceId} />}
      {section === 'orgs' && (adminConfigured ? <Orgs instanceId={instanceId} /> : <p className="text-sm text-hud-muted">{t('admin.needAdmin')}</p>)}
      {section === 'plugins' && <Plugins instanceId={instanceId} adminConfigured={adminConfigured} />}
    </div>
  );
}
