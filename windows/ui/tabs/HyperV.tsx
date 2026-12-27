import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import ConfirmDialog from '../components/ConfirmDialog';
import InventoryBar from '../components/InventoryBar';
import { API, errText, fmtUptime, post, useAction, type useInventory, type Vm, type VmList } from '../useWindows';

type Act = 'start' | 'shutdown' | 'turnoff' | 'checkpoint';

export default function HyperV({ instanceId, canAct, inv }: { instanceId: string; canAct: boolean; inv: ReturnType<typeof useInventory<VmList>> }) {
  const { t } = useTranslation('mod:windows');
  const [pending, setPending] = useState<{ vm: Vm; action: Act } | null>(null);
  const act = useAction();
  const cancel = useCallback(() => setPending(null), []);
  const doAct = () => pending && void act.run(() => post(`${API}/${instanceId}/hyperv/${pending.vm.id}/${pending.action}`), { success: true })
    .then((r) => { if (r) { setPending(null); void inv.reload(); } });
  const vms = inv.data?.vms ?? [];
  const th = 'px-2 py-1 text-left text-xs font-normal text-hud-muted';

  return (
    <div className="flex flex-col gap-3" data-testid="win-hyperv">
      <InventoryBar checkedAt={inv.view?.checkedAt ?? null} error={inv.error} busy={inv.busy} canAct={canAct} onRefresh={() => void inv.refresh()} />
      <div className="overflow-auto"><table className="w-full text-sm">
        <thead><tr><th className={th}>{t('vm.name')}</th><th className={th}>{t('vm.state')}</th><th className={th}>{t('vm.cpu')}</th><th className={th}>{t('vm.memory')}</th><th className={th}>{t('vm.uptime')}</th><th className={th}>{t('vm.checkpoints')}</th><th className={th} /></tr></thead>
        <tbody>{vms.map((v) => {
          const actions: Act[] = v.state === 'Running' ? ['shutdown', 'turnoff', 'checkpoint'] : ['start', 'checkpoint'];
          return (
            <tr key={v.id} className="border-t border-hud-border/40" data-testid="win-vm-row">
              <td className="px-2 py-1">{v.name}</td>
              <td className={`px-2 py-1 text-xs ${v.state === 'Running' ? 'text-hud-ok' : 'text-hud-muted'}`}>{v.state ? t(`vm.s.${v.state}`, { defaultValue: v.state }) : '—'}</td>
              <td className="px-2 py-1 text-xs tabular-nums">{v.cpuPct ?? '—'}</td><td className="px-2 py-1 text-xs tabular-nums">{v.memoryMb ?? '—'}</td>
              <td className="px-2 py-1 text-xs">{v.state === 'Running' ? fmtUptime(v.uptimeSec, t) : '—'}</td><td className="px-2 py-1 text-xs tabular-nums">{v.checkpoints}</td>
              <td className="px-2 py-1 text-right"><span className="inline-flex flex-wrap justify-end gap-1">
                {actions.map((a) => <Button key={a} data-testid={`win-vm-${a}`} disabled={!canAct} onClick={() => setPending({ vm: v, action: a })}>{t(`vm.a.${a}`)}</Button>)}
              </span></td>
            </tr>);
        })}
          {vms.length === 0 && <tr><td colSpan={7} className="px-2 py-3 text-sm text-hud-muted">{t('vm.empty')}</td></tr>}</tbody></table></div>
      {pending && <ConfirmDialog title={t('vm.confirmTitle', { action: t(`vm.a.${pending.action}`), name: pending.vm.name })} warning={pending.action === 'turnoff' ? t('vm.turnoffWarn') : t('vm.confirmWarn')} confirmLabel={t(`vm.a.${pending.action}`)} busy={act.busy} error={errText(t, act.error)} onCancel={cancel} onConfirm={doAct} />}
    </div>
  );
}
