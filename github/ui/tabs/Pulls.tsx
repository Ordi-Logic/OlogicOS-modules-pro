import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, HudPanel, inputClass, useAction } from '@ologicos/sdk';
import { errText, fmtDate, repoUrl, send } from '../useGithub';
import { ConfirmDialog, Ext, Table, type Pending } from '../components/common';
import type { TabProps } from './types';

const METHODS = ['merge', 'squash', 'rebase'] as const;

export default function Pulls({ instanceId, repos, canAct, onChanged }: TabProps) {
  const { t, i18n } = useTranslation('mod:github');
  const { run, busy, error } = useAction();
  const [method, setMethod] = useState<(typeof METHODS)[number]>('merge');
  const [pending, setPending] = useState<Pending | null>(null);
  const [comment, setComment] = useState<{ repo: string; number: number; body: string } | null>(null);
  const [issue, setIssue] = useState({ repo: '', title: '', body: '' });
  const pulls = repos.flatMap((r) => (r.pulls ?? []).map((p) => ({ repo: r.fullName, p })));
  const issues = repos.flatMap((r) => (r.issues ?? []).map((i) => ({ repo: r.fullName, i })));
  const act = async (url: string, json: unknown) => {
    const ok = await run(async () => { await send(url, 'POST', json); return true; }, { success: true });
    if (ok) onChanged();
    return ok;
  };
  const submitIssue = async (e: FormEvent) => {
    e.preventDefault();
    if (await act(`${repoUrl(instanceId, issue.repo)}/issues`, { title: issue.title.trim(), body: issue.body })) setIssue({ repo: issue.repo, title: '', body: '' });
  };
  const submitComment = async (e: FormEvent) => {
    e.preventDefault();
    if (comment && await act(`${repoUrl(instanceId, comment.repo)}/issues/${comment.number}/comments`, { body: comment.body })) setComment(null);
  };
  const commentButton = (repo: string, number: number) => <Button onClick={() => setComment({ repo, number, body: '' })}>{t('issues.comment')}</Button>;

  return (
    <div className="flex flex-col gap-4">
      {error && <p role="alert" className="text-sm text-hud-danger">{errText(t, error)}</p>}
      {comment && (
        <HudPanel title={t('issues.commentOn', { target: `${comment.repo}#${comment.number}` })}>
          <form className="flex flex-col gap-2" onSubmit={(e) => void submitComment(e)}>
            <textarea className={inputClass} rows={3} aria-label={t('issues.body')} value={comment.body} onChange={(e) => setComment({ ...comment, body: e.target.value })} required />
            <div className="flex justify-end gap-2"><Button type="button" onClick={() => setComment(null)}>{t('cancel')}</Button><Button type="submit" variant="primary" disabled={busy || !comment.body.trim()}>{t('issues.send')}</Button></div>
          </form>
        </HudPanel>)}
      <HudPanel title={t('pulls.title')} collapsible defaultOpen={false}>
        {canAct && (
          <label className="mb-2 flex items-center gap-2 text-sm"><span className="hud-label">{t('pulls.method')}</span>
            <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>{METHODS.map((m) => <option key={m} value={m}>{t(`pulls.methods.${m}`)}</option>)}</select></label>)}
        <Table empty={t('pulls.empty')} head={[t('repos.name'), t('pulls.title'), t('pulls.author'), t('pulls.opened'), '']}>
          {pulls.map(({ repo, p }) => (
            <tr key={`${repo}-${p.number}`} className="border-t border-hud-border/50" data-testid="gh-pull">
              <td className="p-1">{repo}</td>
              <td className="p-1"><Ext href={p.url}>#{p.number} {p.title}</Ext>{p.draft && <span className="ml-2 text-xs text-hud-muted">{t('pulls.draft')}</span>}<span className="block text-xs text-hud-muted">{p.head} → {p.base}</span></td>
              <td className="p-1">{p.author}</td>
              <td className="p-1 tabular-nums">{fmtDate(p.createdAt, i18n.language)}</td>
              <td className="whitespace-nowrap p-1 text-right">
                {canAct && (<>{commentButton(repo, p.number)}<Button disabled={busy || p.draft} onClick={() => setPending({
                  title: t('pulls.mergeTitle'), warning: t('pulls.mergeText', { target: `${repo}#${p.number}`, base: p.base, method: t(`pulls.methods.${method}`) }), confirmLabel: t('pulls.merge'),
                  run: () => act(`${repoUrl(instanceId, repo)}/pulls/${p.number}/merge`, { method }),
                })}>{t('pulls.merge')}</Button></>)}
              </td>
            </tr>))}
        </Table>
      </HudPanel>
      {canAct && (
        <HudPanel title={t('issues.create')} collapsible defaultOpen={false}>
          <form className="flex flex-col gap-2" onSubmit={(e) => void submitIssue(e)}>
            <select className={inputClass} aria-label={t('repos.name')} value={issue.repo} onChange={(e) => setIssue({ ...issue, repo: e.target.value })} required>
              <option value="">{t('issues.chooseRepo')}</option>{repos.filter((r) => !r.archived).map((r) => <option key={r.fullName}>{r.fullName}</option>)}
            </select>
            <input className={inputClass} aria-label={t('issues.title')} placeholder={t('issues.title')} maxLength={256} value={issue.title} onChange={(e) => setIssue({ ...issue, title: e.target.value })} required />
            <textarea className={inputClass} rows={3} aria-label={t('issues.body')} placeholder={t('issues.body')} value={issue.body} onChange={(e) => setIssue({ ...issue, body: e.target.value })} />
            <div><Button type="submit" variant="primary" disabled={busy || !issue.repo || !issue.title.trim()}>{t('issues.createBtn')}</Button></div>
          </form>
        </HudPanel>)}
      <HudPanel title={t('repos.issues')} collapsible defaultOpen={false}>
        <Table empty={t('issues.empty')} head={[t('repos.name'), t('issues.title'), t('pulls.author'), t('pulls.opened'), '']}>
          {issues.map(({ repo, i }) => (
            <tr key={`${repo}-${i.number}`} className="border-t border-hud-border/50" data-testid="gh-issue">
              <td className="p-1">{repo}</td>
              <td className="p-1"><Ext href={i.url}>#{i.number} {i.title}</Ext>{i.labels.length > 0 && <span className="block text-xs text-hud-muted">{i.labels.join(', ')}</span>}</td>
              <td className="p-1">{i.author}</td>
              <td className="p-1 tabular-nums">{fmtDate(i.createdAt, i18n.language)}</td>
              <td className="whitespace-nowrap p-1 text-right">
                {canAct && (<>{commentButton(repo, i.number)}<Button disabled={busy} onClick={() => setPending({
                  title: t('issues.closeTitle'), warning: t('issues.closeText', { target: `${repo}#${i.number}` }), confirmLabel: t('issues.close'),
                  run: () => act(`${repoUrl(instanceId, repo)}/issues/${i.number}/close`, {}),
                })}>{t('issues.close')}</Button></>)}
              </td>
            </tr>))}
        </Table>
      </HudPanel>
      {pending && <ConfirmDialog pending={pending} busy={busy} onClose={() => setPending(null)} />}
    </div>
  );
}
