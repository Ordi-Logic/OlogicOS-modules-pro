import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import { useList, useSend } from '../useGrafana';
import { Cell, ListState, Row, Section, Table, useDialog } from '../components/shared';

interface User { id: number; login: string; name: string; email: string; role?: string; disabled: boolean; admin?: boolean }
export const ROLES = ['Viewer', 'Editor', 'Admin', 'None'];

function ServerUsers({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:grafana');
  const list = useList<User>(instanceId, '/server-users', 'users');
  const { send, busy } = useSend(instanceId, list.reload);
  const dialog = useDialog(busy);
  return (
    <Section title={t('admin.serverUsers')}>
      <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
      {list.items.length > 0 && (
        <Table head={[t('admin.login'), t('admin.email'), '']}>
          {list.items.map((u) => (
            <Row key={u.id}>
              <Cell>{u.login}{u.disabled && <span className="ml-2 text-xs text-hud-warn">{t('admin.disabled')}</span>}</Cell><Cell>{u.email}</Cell>
              <Cell className="flex justify-end gap-1">
                <Button onClick={() => dialog.open({ title: t('admin.password'), confirmLabel: t('save'), fields: [{ key: 'password', label: t('admin.password'), type: 'password' }], onSubmit: async (v) => !!(await send('PUT', `/users/${u.id}/password`, v)) })}>{t('admin.password')}</Button>
                <Button disabled={busy} onClick={() => void send('POST', `/users/${u.id}/disabled`, { disabled: !u.disabled })}>{t(u.disabled ? 'admin.enable' : 'admin.disable')}</Button>
                <Button onClick={() => dialog.open({ title: t('delete'), warning: t('admin.deleteWarn', { name: u.login }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `/users/${u.id}`)) })}>{t('delete')}</Button>
              </Cell>
            </Row>
          ))}
        </Table>
      )}
      {dialog.node}
    </Section>
  );
}

export default function Users({ instanceId, adminConfigured }: { instanceId: string; adminConfigured: boolean }) {
  const { t } = useTranslation('mod:grafana');
  const list = useList<User>(instanceId, '/users', 'users');
  const { send, busy } = useSend(instanceId, list.reload);
  const dialog = useDialog(busy);
  const roleField = (initial?: string) => ({ key: 'role', label: t('admin.role'), type: 'select' as const, initial: initial ?? 'Viewer', options: ROLES.map((r) => ({ value: r, label: r })) });
  return (
    <div className="flex flex-col gap-4">
      <Section title={t('admin.users')} actions={(
        <>
          <Button onClick={() => dialog.open({ title: t('admin.addUser'), confirmLabel: t('add'), fields: [{ key: 'login', label: t('admin.loginOrEmail') }, roleField()], onSubmit: async (v) => !!(await send('POST', '/org-users', v)) })}>{t('admin.addUser')}</Button>
          {adminConfigured && <Button onClick={() => dialog.open({
            title: t('admin.createUser'), confirmLabel: t('add'),
            fields: [{ key: 'login', label: t('admin.login') }, { key: 'password', label: t('admin.password'), type: 'password' }, { key: 'email', label: t('admin.email'), optional: true }, { key: 'name', label: t('col.name'), optional: true }, roleField()],
            onSubmit: async (v) => !!(await send('POST', '/users', Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '')))),
          })}>{t('admin.createUser')}</Button>}
        </>
      )}>
        <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
        {list.items.length > 0 && (
          <Table head={[t('admin.login'), t('admin.email'), t('admin.role'), '']}>
            {list.items.map((u) => (
              <Row key={u.id}>
                <Cell>{u.login}</Cell><Cell>{u.email}</Cell><Cell>{u.role}</Cell>
                <Cell className="flex justify-end gap-1">
                  <Button onClick={() => dialog.open({ title: t('admin.role'), confirmLabel: t('save'), fields: [roleField(u.role)], onSubmit: async (v) => !!(await send('PATCH', `/users/${u.id}/role`, v)) })}>{t('admin.role')}</Button>
                  <Button onClick={() => dialog.open({ title: t('admin.removeFromOrg'), warning: t('admin.removeWarn', { name: u.login }), confirmLabel: t('admin.removeFromOrg'), onSubmit: async () => !!(await send('DELETE', `/org-users/${u.id}`)) })}>{t('admin.removeFromOrg')}</Button>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
      {adminConfigured ? <ServerUsers instanceId={instanceId} /> : <p className="text-sm text-hud-muted">{t('admin.needAdmin')}</p>}
      {dialog.node}
    </div>
  );
}
