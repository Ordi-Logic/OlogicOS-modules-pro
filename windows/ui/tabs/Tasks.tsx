import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, inputClass } from '@ologicos/sdk';
import ConfirmDialog from '../components/ConfirmDialog';
import InventoryBar from '../components/InventoryBar';
import { API, errText, post, useAction, useInventory, type Task } from '../useWindows';

type Act = 'run' | 'stop' | 'enable' | 'disable';

export default function Tasks({ instanceId, canAct }: { instanceId: string; canAct: boolean }) {
  const { t, i18n } = useTranslation('mod:windows');
  const inv = useInventory<{ tasks: Task[] }>(instanceId, 'tasks', canAct);
  const [search, setSearch] = useState('');
  const [failedOnly, setFailedOnly] = useState(false);
  const [pending, setPending] = useState<{ task: Task; action: Act } | null>(null);
  const act = useAction();
  const cancel = useCallback(() => setPending(null), []);
  const doAct = () => pending && void act.run(() => post(`${API}/${instanceId}/tasks/action`, { action: pending.action, path: pending.task.path, name: pending.task.name }), { success: true })
    .then((r) => { if (r) { setPending(null); void inv.reload(); } });
  const q = search.trim().toLowerCase();
  const all = inv.data?.tasks ?? [];
  const shown = all.filter((k) => (!failedOnly || k.failed) && (!q || `${k.path}${k.name}`.toLowerCase().includes(q)));
  const date = (v: string | null) => (v ? new Date(v).toLocaleString(i18n.language) : '—');
  const th = 'px-2 py-1 text-left text-xs font-normal text-hud-muted';

  return (
    <div className="flex flex-col gap-3" data-testid="win-tasks">
      <InventoryBar checkedAt={inv.view?.checkedAt ?? null} error={inv.error} busy={inv.busy} canAct={canAct} onRefresh={() => void inv.refresh()}>
        <input className={`${inputClass} !w-48`} type="search" aria-label={t('tasks.search')} placeholder={t('tasks.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" data-testid="win-tasks-failed" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} />{t('tasks.failedOnly')}</label>
      </InventoryBar>
      {inv.data && <div className="overflow-auto"><table className="w-full text-sm">
        <thead><tr><th className={th}>{t('tasks.name')}</th><th className={th}>{t('tasks.state')}</th><th className={th}>{t('tasks.lastRun')}</th><th className={th}>{t('tasks.result')}</th><th className={th}>{t('tasks.nextRun')}</th><th className={th} /></tr></thead>
        <tbody>{shown.map((k) => {
          const actions: Act[] = k.state === 'Disabled' ? ['enable'] : [k.state === 'Running' ? 'stop' : 'run', 'disable'];
          return (
            <tr key={`${k.path}${k.name}`} className="border-t border-hud-border/40" data-testid="win-task-row">
              <td className="px-2 py-1">{k.name}<div className="text-xs text-hud-muted">{k.path}</div></td>
              <td className="px-2 py-1 text-xs">{k.state ? t(`tasks.s.${k.state}`, { defaultValue: k.state }) : '—'}</td>
              <td className="px-2 py-1 text-xs">{date(k.lastRun)}</td>
              <td className={`px-2 py-1 text-xs ${k.failed ? 'text-hud-danger' : 'text-hud-muted'}`}>{k.failed ? t('tasks.failed', { code: k.lastResult }) : k.lastRun && k.lastResult === 0 ? t('tasks.ok') : '—'}</td>
              <td className="px-2 py-1 text-xs">{date(k.nextRun)}</td>
              <td className="px-2 py-1 text-right"><span className="inline-flex gap-1">
                {actions.map((a) => <Button key={a} data-testid={`win-task-${a}`} disabled={!canAct} onClick={() => setPending({ task: k, action: a })}>{t(`tasks.a.${a}`)}</Button>)}
              </span></td>
            </tr>);
        })}
          {shown.length === 0 && <tr><td colSpan={6} className="px-2 py-3 text-sm text-hud-muted">{t('tasks.empty')}</td></tr>}</tbody></table></div>}
      {pending && <ConfirmDialog title={t('tasks.confirmTitle', { action: t(`tasks.a.${pending.action}`), name: pending.task.name })} warning={t('tasks.confirmWarn')} confirmLabel={t(`tasks.a.${pending.action}`)} busy={act.busy} error={errText(t, act.error)} onCancel={cancel} onConfirm={doAct} />}
    </div>
  );
}
