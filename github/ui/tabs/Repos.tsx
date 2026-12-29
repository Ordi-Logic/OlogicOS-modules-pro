import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import { fmtDate } from '../useGithub';
import { Ext, Table } from '../components/common';
import type { TabProps } from './types';

export default function Repos({ repos, onAdmin }: TabProps & { onAdmin?: (fullName: string) => void }) {
  const { t, i18n } = useTranslation('mod:github');
  return (
    <Table empty={t('repos.empty')} head={[t('repos.name'), t('repos.visibility'), t('repos.branch'), t('tabs.pulls'), t('repos.issues'), t('repos.pushed'), '']}>
      {repos.map((r) => (
        <tr key={r.fullName} className="border-t border-hud-border/50" data-testid="gh-repo">
          <td className="p-1"><Ext href={r.url}>{r.fullName}</Ext>{r.error && <span className="ml-2 text-xs text-hud-warn">{t('repos.partial')}</span>}</td>
          <td className="p-1">{r.private ? t('repos.private') : t('repos.public')}{r.archived ? ` · ${t('repos.archived')}` : ''}</td>
          <td className="p-1">{r.defaultBranch}</td>
          <td className="p-1 tabular-nums">{r.pulls?.length ?? '—'}</td>
          <td className="p-1 tabular-nums">{r.issues?.length ?? '—'}</td>
          <td className="p-1 tabular-nums">{fmtDate(r.pushedAt, i18n.language)}</td>
          <td className="p-1 text-right">{onAdmin && <Button onClick={() => onAdmin(r.fullName)}>{t('repos.manage')}</Button>}</td>
        </tr>))}
    </Table>
  );
}
