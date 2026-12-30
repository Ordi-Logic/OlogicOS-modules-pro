import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import { healthText, useList, useSend, type Datasource } from '../useGrafana';
import { Cell, ListState, Row, Section, Table, useDialog, type Field, type Values } from '../components/shared';

export default function Datasources({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:grafana');
  const list = useList<Datasource>(instanceId, '/datasources', 'datasources');
  const { send, busy } = useSend(instanceId, list.reload);
  const test = useSend(instanceId);
  const dialog = useDialog(busy);
  const [health, setHealth] = useState<Record<string, string>>({});

  const fields = (d?: Datasource): Field[] => [
    { key: 'name', label: t('col.name'), initial: d?.name },
    ...(d ? [] : [{ key: 'type', label: t('admin.dsType'), initial: 'prometheus' }]),
    { key: 'url', label: t('admin.url'), initial: d?.url, optional: true },
    { key: 'database', label: t('admin.database'), initial: d?.database ?? '', optional: true },
    { key: 'user', label: t('admin.dbUser'), optional: true },
    { key: 'secretKind', label: t('admin.secretKind'), type: 'select', options: ['password', 'basicAuthPassword', 'token'].map((k) => ({ value: k, label: t(`admin.secrets.${k}`) })) },
    { key: 'secret', label: t('admin.secret'), type: 'password', optional: true },
    { key: 'isDefault', label: t('admin.isDefault'), type: 'checkbox', initial: d?.isDefault },
  ];
  // Champ vide = inchangé à la modification.
  const body = (v: Values) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ''));
  const run = async (uid: string) => {
    const r = await test.send<{ health: string }>('POST', `/datasources/${uid}/test`);
    if (r) setHealth((h) => ({ ...h, [uid]: r.health }));
  };

  return (
    <Section title={t('admin.datasources')} actions={<Button onClick={() => dialog.open({ title: t('admin.addDatasource'), confirmLabel: t('add'), fields: fields(), onSubmit: async (v) => !!(await send('POST', '/datasources', body(v))) })}>{t('admin.addDatasource')}</Button>}>
      <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
      {list.items.length > 0 && (
        <Table head={[t('col.name'), t('admin.dsType'), t('admin.url'), t('col.state'), '']}>
          {list.items.map((d) => (
            <Row key={d.uid}>
              <Cell>{d.name}{d.isDefault && <span className="ml-2 text-xs text-hud-accent">{t('admin.isDefault')}</span>}</Cell>
              <Cell>{d.type}</Cell><Cell className="break-all text-xs text-hud-muted">{d.url}</Cell>
              <Cell className={healthText[health[d.uid] ?? 'unknown']}>{health[d.uid] ? t(`health.${health[d.uid]}`) : '—'}</Cell>
              <Cell className="flex justify-end gap-1">
                <Button onClick={() => void run(d.uid)}>{t('admin.test')}</Button>
                {!d.readOnly && (
                  <>
                    <Button onClick={() => dialog.open({ title: t('edit'), confirmLabel: t('save'), fields: fields(d), onSubmit: async (v) => !!(await send('PUT', `/datasources/${d.uid}`, body(v))) })}>{t('edit')}</Button>
                    <Button onClick={() => dialog.open({ title: t('delete'), warning: t('admin.deleteWarn', { name: d.name }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `/datasources/${d.uid}`)) })}>{t('delete')}</Button>
                  </>
                )}
              </Cell>
            </Row>
          ))}
        </Table>
      )}
      {dialog.node}
    </Section>
  );
}
