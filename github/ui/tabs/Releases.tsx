import { useTranslation } from 'react-i18next';
import { fmtDate } from '../useGithub';
import { Ext, Table } from '../components/common';
import type { TabProps } from './types';

export default function Releases({ repos }: TabProps) {
  const { t, i18n } = useTranslation('mod:github');
  const rows = repos.flatMap((r) => (r.releases ?? []).map((x) => ({ repo: r.fullName, x }))).sort((a, b) => (b.x.publishedAt ?? '').localeCompare(a.x.publishedAt ?? ''));
  return (
    <Table empty={t('releases.empty')} head={[t('repos.name'), t('releases.tag'), t('releases.name'), t('releases.published')]}>
      {rows.map(({ repo, x }) => (
        <tr key={`${repo}-${x.id}`} className="border-t border-hud-border/50">
          <td className="p-1">{repo}</td>
          <td className="p-1"><Ext href={x.url}>{x.tag}</Ext>{x.prerelease && <span className="ml-2 text-xs text-hud-warn">{t('releases.prerelease')}</span>}</td>
          <td className="p-1">{x.name}</td>
          <td className="p-1 tabular-nums">{fmtDate(x.publishedAt, i18n.language)}</td>
        </tr>))}
    </Table>
  );
}
