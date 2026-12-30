import { useTranslation } from 'react-i18next';
import { healthText, useErrText, type Snapshot } from '../useGrafana';
import { Cell, Row, Section, Table } from '../components/shared';

export default function Overview({ snapshot: s }: { snapshot: Snapshot }) {
  const { t, i18n } = useTranslation('mod:grafana');
  const errText = useErrText();
  const tiles = [
    ['version', s.version], ['org', s.org], ['database', s.database], ['dashboards', s.counts.dashboards],
    ['datasources', s.counts.datasources], ['unhealthy', s.counts.unhealthy], ['firing', s.counts.firing],
  ] as const;
  return (
    <div className="flex flex-col gap-4">
      {s.error && <p role="alert" className="text-sm text-hud-danger">{errText(s.error)}</p>}
      {s.unavailable.map((u) => <p key={u.section} className="text-sm text-hud-warn">{t('overview.unavailable', { section: t(`overview.${u.section}`), reason: errText(u.code) })}</p>)}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded border border-hud-border p-2"><dt className="hud-label">{t(`overview.${k}`)}</dt><dd className="text-lg tabular-nums">{v ?? '—'}</dd></div>
        ))}
      </dl>
      <Section title={t('overview.alerts')}>
        {s.alerts.length === 0 ? <p className="text-sm text-hud-muted">{t('overview.noAlerts')}</p> : (
          <Table head={[t('col.name'), t('col.severity'), t('col.folder'), t('col.since')]}>
            {s.alerts.map((a) => (
              <Row key={a.fingerprint}>
                <Cell><div className="text-hud-warn">{a.name}</div>{a.summary && <div className="text-xs text-hud-muted">{a.summary}</div>}</Cell>
                <Cell>{a.severity ?? '—'}</Cell><Cell>{a.folder ?? '—'}</Cell>
                <Cell>{a.startsAt ? new Date(a.startsAt).toLocaleString(i18n.language) : '—'}</Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
      {s.datasources.length > 0 && (
        <Section title={t('overview.datasources')}>
          <ul className="grid gap-1 sm:grid-cols-2">
            {s.datasources.map((d) => (
              <li key={d.uid} className="flex justify-between gap-2 text-sm"><span className="truncate">{d.name}</span><span className={healthText[d.health ?? 'unknown']}>{t(`health.${d.health ?? 'unknown'}`)}</span></li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
