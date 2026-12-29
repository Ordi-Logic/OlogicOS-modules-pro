import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError, Button, inputClass, useAuthRole, useInstances, useLiveData } from '@ologicos/sdk';
import PlanEditor from './PlanEditor';
import { base, codeOf, isActive, minutes, toneOf, toneText, useStatus, type Plan } from './api';

type Ask = 'arm' | 'real' | null;

export default function Workspace({ initialInstanceId }: { initialInstanceId?: string }) {
  const { t, i18n } = useTranslation('mod:ups');
  const { data: instances = [] } = useInstances('ups');
  const [picked, setPicked] = useState(initialInstanceId ?? '');
  const id = instances.find((i) => i.id === picked)?.id ?? instances[0]?.id ?? null;
  const isAdmin = useAuthRole(['admin']);
  const { data, reload } = useStatus(id);
  const fetchPlan = useCallback((signal: AbortSignal) => apiFetch<Plan>(`${base(id ?? '')}/plan`, { signal }), [id]);
  const plan = useLiveData<Plan>(id ? fetchPlan : null, { key: `ups-plan:${id}` });
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ code: string; details: string[] } | null>(null);

  const act = async (path: string, json?: unknown) => {
    if (!id) return;
    setBusy(true); setFailure(null);
    try {
      await apiFetch(`${base(id)}/${path}`, { method: 'POST', json: json ?? {} });
      setAsk(null);
      await Promise.all([reload(), plan.reload()]);
    } catch (e) {
      setFailure({ code: codeOf(e), details: e instanceof ApiError ? e.details.map((d: unknown) => (typeof d === 'string' ? d : `${(d as { label: string }).label} : ${(d as { reason: string }).reason}`)) : [] });
    } finally { setBusy(false); }
  };

  if (!id) return <p className="p-4 text-sm text-hud-muted">{t('noInstance')}</p>;
  const tone = toneOf(data);
  const reading = data?.reading;
  const run = data?.run;
  const armed = plan.data?.armed === true;
  const runtime = minutes(reading?.runtimeSec);
  const facts: [string, string][] = [
    [t('charge'), reading?.charge == null ? '—' : `${reading.charge} %`],
    [t('runtime'), runtime === null ? '—' : t('minutes', { count: runtime })],
    [t('load'), reading?.load == null ? '—' : `${reading.load} %`],
    [t('model'), reading?.model ?? '—'],
  ];

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-4 text-hud-text">
      <div className="flex flex-wrap items-center gap-3">
        {instances.length > 1 && (
          <select className={`${inputClass} max-w-xs`} aria-label={t('instance')} value={id} onChange={(e) => setPicked(e.target.value)}>
            {instances.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        )}
        <span className={`text-sm font-semibold ${toneText[tone]}`}>{t(`state.${data?.lost ? 'lost' : data?.onBattery ? 'battery' : reading ? 'mains' : 'unknown'}`)}</span>
        {reading?.replaceBattery && <span className="text-sm text-hud-warn">{t('replaceBattery')}</span>}
        {data?.error && <span className="text-sm text-hud-danger">{t(`errors.${data.error}`, { defaultValue: data.error })}</span>}
        <Button className="ml-auto" disabled={busy} onClick={() => void act('check')}>{t('refresh')}</Button>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label} className="border border-hud-border bg-hud-surface p-2"><dt className="text-xs text-hud-muted">{label}</dt><dd className="tabular-nums">{value}</dd></div>
        ))}
      </dl>

      <section className="flex flex-col gap-2 border border-hud-accent bg-hud-surface p-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className={armed ? 'font-semibold text-hud-warn' : 'text-hud-muted'} data-testid="armed-state">
            {armed ? t('armed', { name: plan.data?.armedBy?.username ?? '—' }) : t('disarmed')}
          </span>
          {isAdmin && (
            <span className="ml-auto flex flex-wrap gap-2">
              {armed ? <Button disabled={busy} onClick={() => void act('arm', { armed: false })}>{t('disarm')}</Button>
                : <Button disabled={busy || !plan.data?.steps.length} onClick={() => setAsk('arm')}>{t('arm')}</Button>}
              <Button disabled={busy || isActive(run) || !plan.data?.steps.length} onClick={() => void act('run', { simulate: true })}>{t('simulate')}</Button>
              <Button disabled={busy || isActive(run) || !armed} onClick={() => setAsk('real')}>{t('runNow')}</Button>
              {isActive(run) && <Button disabled={busy} onClick={() => void act('cancel')}>{t('cancelRun')}</Button>}
            </span>
          )}
        </div>
        {ask && (
          <div role="group" aria-label={t(`ask.${ask}.title`)} className="flex flex-col gap-2 border-t border-hud-border pt-2">
            <p className={ask === 'real' ? 'text-hud-danger' : 'text-hud-warn'}>{t(`ask.${ask}.text`)}</p>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => void (ask === 'arm' ? act('arm', { armed: true }) : act('run', { simulate: false }))}>{t(`ask.${ask}.title`)}</Button>
              <Button disabled={busy} onClick={() => setAsk(null)}>{t('cancel')}</Button>
            </div>
          </div>
        )}
        {failure && (
          <div role="alert" className="text-hud-danger">
            <p>{t(`errors.${failure.code}`, { defaultValue: failure.code })}</p>
            <ul className="text-xs">{failure.details.map((d) => <li key={d}>{d}</li>)}</ul>
          </div>
        )}
      </section>

      {run && (
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-semibold text-hud-primary">
            {t(run.simulate ? 'run.simulated' : 'run.real')} · {t(`phase.${run.phase}`)} · {new Date(run.startedAt).toLocaleString(i18n.language)}
          </h3>
          <ol className="max-h-48 overflow-auto text-xs text-hud-muted">
            {run.log.map((l, n) => (
              <li key={n}>
                {new Date(l.at).toLocaleTimeString(i18n.language)} — {t(`log.${l.what}`, { defaultValue: l.what })}
                {l.target ? ` : ${l.target}` : ''}{l.reason ? ` (${t(`reason.${l.reason}`)})` : ''}
                {l.error ? <span className="text-hud-danger"> · {t(`errors.${l.error}`, { defaultValue: l.error })}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      )}

      {plan.data && <PlanEditor key={id} instanceId={id} plan={plan.data} editable={isAdmin} onSaved={() => void plan.reload()} />}
    </div>
  );
}
