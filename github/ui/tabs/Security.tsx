import { useTranslation } from 'react-i18next';
import { ALERT_KINDS, fmtDate } from '../useGithub';
import { Ext, Table } from '../components/common';
import type { TabProps } from './types';

const RANK: Record<string, number> = { critical: 0, high: 1, error: 1, medium: 2, warning: 2 };

export default function Security({ repos }: TabProps) {
  const { t, i18n } = useTranslation('mod:github');
  const rows = repos.flatMap((r) => ALERT_KINDS.flatMap((kind) => (r.alerts?.[kind] ?? []).map((a) => ({ repo: r.fullName, kind, a }))))
    .sort((x, y) => (RANK[x.a.severity ?? ''] ?? 3) - (RANK[y.a.severity ?? ''] ?? 3));
  const unavailable = repos.filter((r) => r.alerts && ALERT_KINDS.some((k) => r.alerts![k] === null)).length;
  return (
    <div className="flex flex-col gap-2">
      {unavailable > 0 && <p className="text-xs text-hud-muted">{t('security.unavailable', { count: unavailable })}</p>}
      <Table empty={t('security.empty')} head={[t('repos.name'), t('security.kind'), t('security.severity'), t('security.summary'), t('pulls.opened')]}>
        {rows.map(({ repo, kind, a }) => (
          <tr key={`${repo}-${kind}-${a.number}`} className="border-t border-hud-border/50" data-testid="gh-alert">
            <td className="p-1">{repo}</td>
            <td className="p-1">{t(`security.kinds.${kind}`)}</td>
            <td className={`p-1 ${(RANK[a.severity ?? ''] ?? 3) <= 1 ? 'text-hud-danger' : 'text-hud-warn'}`}>{a.severity ?? '—'}</td>
            <td className="p-1"><Ext href={a.url}>{a.summary ?? `#${a.number}`}</Ext>{a.subject && <span className="block text-xs text-hud-muted">{a.subject}</span>}</td>
            <td className="p-1 tabular-nums">{fmtDate(a.createdAt, i18n.language)}</td>
          </tr>))}
      </Table>
    </div>
  );
}
