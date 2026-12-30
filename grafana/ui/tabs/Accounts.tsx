import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Modal } from '@ologicos/sdk';
import { useList, useSend } from '../useGrafana';
import { Cell, ListState, Row, Section, Table, useDialog } from '../components/shared';
import { ROLES } from './Users';

interface Account { id: number; name: string; role: string; disabled: boolean; tokens: number }
interface Token { id: number; name: string; expiration: string | null; expired: boolean }

function Tokens({ instanceId, account, onClose, onChange }: { instanceId: string; account: Account; onClose: () => void; onChange: () => unknown }) {
  const { t, i18n } = useTranslation('mod:grafana');
  const path = `/service-accounts/${account.id}/tokens`;
  const list = useList<Token>(instanceId, path, 'tokens');
  const { send, busy } = useSend(instanceId, async () => { await list.reload(); await onChange(); });
  const dialog = useDialog(busy);
  const [created, setCreated] = useState<string | null>(null);
  return (
    <Section title={t('admin.tokensOf', { name: account.name })} actions={(
      <>
        <Button onClick={() => dialog.open({
          title: t('admin.newToken'), confirmLabel: t('add'),
          fields: [{ key: 'name', label: t('col.name') }, { key: 'days', label: t('admin.days'), type: 'number', optional: true }],
          onSubmit: async (v) => {
            const r = await send<{ token: string }>('POST', path, { name: v.name, ...(v.days ? { days: Number(v.days) } : {}) });
            if (r) setCreated(r.token);
            return !!r;
          },
        })}>{t('admin.newToken')}</Button>
        <Button onClick={onClose}>{t('close')}</Button>
      </>
    )}>
      <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
      <ul className="text-sm">
        {list.items.map((k) => (
          <li key={k.id} className="flex items-center justify-between gap-2 border-t border-hud-border/50 py-1">
            <span>{k.name} <span className={k.expired ? 'text-hud-danger' : 'text-hud-muted'}>{k.expiration ? new Date(k.expiration).toLocaleDateString(i18n.language) : t('admin.noExpiry')}</span></span>
            <Button onClick={() => dialog.open({ title: t('delete'), warning: t('admin.deleteWarn', { name: k.name }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `${path}/${k.id}`)) })}>{t('delete')}</Button>
          </li>
        ))}
      </ul>
      {created && (
        <Modal title={t('admin.newToken')} onClose={() => setCreated(null)}>
          <p className="mb-2 text-sm text-hud-warn">{t('admin.tokenOnce')}</p>
          <code className="block select-all break-all rounded border border-hud-border p-2 text-xs" data-testid="grafana-token">{created}</code>
        </Modal>
      )}
      {dialog.node}
    </Section>
  );
}

export default function Accounts({ instanceId }: { instanceId: string }) {
  const { t } = useTranslation('mod:grafana');
  const list = useList<Account>(instanceId, '/service-accounts', 'accounts');
  const { send, busy } = useSend(instanceId, list.reload);
  const dialog = useDialog(busy);
  const [open, setOpen] = useState<Account | null>(null);
  const role = (initial?: string) => ({ key: 'role', label: t('admin.role'), type: 'select' as const, initial: initial ?? 'Viewer', options: ROLES.map((r) => ({ value: r, label: r })) });
  return (
    <div className="flex flex-col gap-4">
      <Section title={t('admin.accounts')} actions={<Button onClick={() => dialog.open({ title: t('admin.newAccount'), confirmLabel: t('add'), fields: [{ key: 'name', label: t('col.name') }, role()], onSubmit: async (v) => !!(await send('POST', '/service-accounts', v)) })}>{t('admin.newAccount')}</Button>}>
        <ListState loading={list.loading} error={list.error} empty={!list.items.length} />
        {list.items.length > 0 && (
          <Table head={[t('col.name'), t('admin.role'), t('admin.tokens'), '']}>
            {list.items.map((a) => (
              <Row key={a.id}>
                <Cell>{a.name}{a.disabled && <span className="ml-2 text-xs text-hud-warn">{t('admin.disabled')}</span>}</Cell><Cell>{a.role}</Cell><Cell>{a.tokens}</Cell>
                <Cell className="flex justify-end gap-1">
                  <Button onClick={() => setOpen(a)}>{t('admin.tokens')}</Button>
                  <Button onClick={() => dialog.open({ title: t('admin.role'), confirmLabel: t('save'), fields: [role(a.role)], onSubmit: async (v) => !!(await send('PATCH', `/service-accounts/${a.id}`, v)) })}>{t('admin.role')}</Button>
                  <Button disabled={busy} onClick={() => void send('PATCH', `/service-accounts/${a.id}`, { disabled: !a.disabled })}>{t(a.disabled ? 'admin.enable' : 'admin.disable')}</Button>
                  <Button onClick={() => dialog.open({ title: t('delete'), warning: t('admin.accountWarn', { name: a.name }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `/service-accounts/${a.id}`)) })}>{t('delete')}</Button>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
      {open && <Tokens key={open.id} instanceId={instanceId} account={open} onClose={() => setOpen(null)} onChange={list.reload} />}
      {dialog.node}
    </div>
  );
}
