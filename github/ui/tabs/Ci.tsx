import { useTranslation } from 'react-i18next';
import { Button, useAction } from '@ologicos/sdk';
import { errText, FAILED, repoUrl, send } from '../useGithub';
import { Ext, Table } from '../components/common';
import type { TabProps } from './types';

export default function Ci({ instanceId, repos, canAct, onChanged }: TabProps) {
  const { t } = useTranslation('mod:github');
  const { run, busy, error } = useAction();
  // Les échecs d'abord.
  const rows = repos.flatMap((r) => (r.runs ?? []).map((x) => ({ repo: r.fullName, run: x }))).sort((a, b) => Number(FAILED.has(b.run.conclusion ?? '')) - Number(FAILED.has(a.run.conclusion ?? '')));
  const act = async (repo: string, id: number, action: 'rerun' | 'cancel', failedOnly = false) => {
    if (await run(async () => { await send(`${repoUrl(instanceId, repo)}/runs/${id}/${action}`, 'POST', action === 'rerun' ? { failedOnly } : {}); return true; }, { success: true })) onChanged();
  };
  return (
    <div className="flex flex-col gap-2">
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      <Table empty={t('ci.empty')} head={[t('repos.name'), t('ci.workflow'), t('repos.branch'), t('ci.result'), '']}>
        {rows.map(({ repo, run: x }) => {
          const running = x.status !== 'completed';
          return (
            <tr key={`${repo}-${x.id}`} className="border-t border-hud-border/50" data-testid="gh-run">
              <td className="p-1">{repo}</td>
              <td className="p-1"><Ext href={x.url}>{x.name}</Ext></td>
              <td className="p-1">{x.branch}</td>
              <td className={`p-1 ${running ? 'text-hud-warn' : FAILED.has(x.conclusion ?? '') ? 'text-hud-danger' : x.conclusion === 'success' ? 'text-hud-ok' : 'text-hud-muted'}`}>{t(`ci.status.${running ? 'running' : x.conclusion}`, { defaultValue: x.conclusion ?? x.status })}</td>
              <td className="whitespace-nowrap p-1 text-right">
                {canAct && (running ? <Button disabled={busy} onClick={() => void act(repo, x.id, 'cancel')}>{t('ci.cancel')}</Button> : (
                  <>{FAILED.has(x.conclusion ?? '') && <Button disabled={busy} onClick={() => void act(repo, x.id, 'rerun', true)}>{t('ci.rerunFailed')}</Button>}<Button disabled={busy} onClick={() => void act(repo, x.id, 'rerun')}>{t('ci.rerun')}</Button></>))}
              </td>
            </tr>);
        })}
      </Table>
    </div>
  );
}
