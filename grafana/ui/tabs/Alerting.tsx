import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import { useList, useSend } from '../useGrafana';
import { Cell, ListState, Row, Section, Table, useDialog } from '../components/shared';

interface Rule { uid: string; title: string; group: string; paused: boolean; provisioned: boolean; state: string | null }
interface Silence { id: string; state: string | null; endsAt: string; comment: string | null; createdBy: string | null; matchers: { name: string; value: string; isRegex: boolean; isEqual: boolean }[] }
interface Contact { uid: string; name: string; type: string }

const matcherText = (m: Silence['matchers'][number]) => `${m.name}${m.isEqual ? (m.isRegex ? '=~' : '=') : (m.isRegex ? '!~' : '!=')}${m.value}`;

export default function Alerting({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:grafana');
  const rules = useList<Rule>(instanceId, '/alert-rules', 'rules', 30_000);
  const silences = useList<Silence>(instanceId, '/silences', 'silences', 30_000);
  const contacts = useList<Contact>(instanceId, '/contact-points', 'contactPoints');
  const { send, busy } = useSend(instanceId, async () => { await rules.reload(); await silences.reload(); });
  const dialog = useDialog(busy);

  const silence = (alertName = '') => dialog.open({
    title: t('alerting.newSilence'), confirmLabel: t('alerting.silence'),
    fields: [
      { key: 'name', label: t('alerting.label'), initial: 'alertname' },
      { key: 'value', label: t('alerting.value'), initial: alertName },
      { key: 'minutes', label: t('alerting.minutes'), type: 'number', initial: '60' },
      { key: 'comment', label: t('alerting.comment') },
    ],
    onSubmit: async (v) => !!(await send('POST', '/silences', { matchers: [{ name: v.name, value: v.value }], durationMinutes: Number(v.minutes), comment: v.comment })),
  });

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('alerting.rules')}>
        <ListState loading={rules.loading} error={rules.error} empty={!rules.items.length} />
        {rules.items.length > 0 && (
          <Table head={[t('col.name'), t('col.group'), t('col.state'), '']}>
            {rules.items.map((r) => (
              <Row key={r.uid}>
                <Cell>{r.title}{r.provisioned && <span className="ml-2 text-xs text-hud-muted">{t('alerting.provisioned')}</span>}</Cell>
                <Cell>{r.group}</Cell>
                <Cell className={r.state === 'firing' ? 'text-hud-danger' : r.state === 'pending' ? 'text-hud-warn' : 'text-hud-muted'}>{r.paused ? t('alerting.paused') : r.state ? t(`alerting.states.${r.state}`, { defaultValue: r.state }) : '—'}</Cell>
                <Cell className="flex justify-end gap-1">
                  {canAct && <Button onClick={() => silence(r.title)}>{t('alerting.silence')}</Button>}
                  {canAct && !r.provisioned && (
                    <>
                      <Button disabled={busy} onClick={() => void send('POST', `/alert-rules/${r.uid}/pause`, { paused: !r.paused })}>{t(r.paused ? 'alerting.resume' : 'alerting.pause')}</Button>
                      <Button onClick={() => dialog.open({ title: t('delete'), warning: t('alerting.deleteWarn', { name: r.title }), confirmLabel: t('delete'), onSubmit: async () => !!(await send('DELETE', `/alert-rules/${r.uid}`)) })}>{t('delete')}</Button>
                    </>
                  )}
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
      <Section title={t('alerting.silences')} actions={canAct && <Button onClick={() => silence()}>{t('alerting.newSilence')}</Button>}>
        <ListState loading={silences.loading} error={silences.error} empty={!silences.items.length} />
        {silences.items.length > 0 && (
          <Table head={[t('alerting.matchers'), t('alerting.comment'), t('alerting.until'), '']}>
            {silences.items.map((s) => (
              <Row key={s.id}>
                <Cell className="break-all text-xs">{s.matchers.map(matcherText).join(', ')}</Cell>
                <Cell>{s.comment}</Cell>
                <Cell>{new Date(s.endsAt).toLocaleString(i18n.language)}</Cell>
                <Cell className="text-right">{canAct && <Button disabled={busy} onClick={() => void send('DELETE', `/silences/${s.id}`)}>{t('alerting.expire')}</Button>}</Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
      <Section title={t('alerting.contacts')}>
        <ListState loading={contacts.loading} error={contacts.error} empty={!contacts.items.length} />
        <ul className="text-sm">{contacts.items.map((c) => <li key={c.uid}>{c.name} <span className="text-hud-muted">({c.type})</span></li>)}</ul>
      </Section>
      {dialog.node}
    </div>
  );
}
