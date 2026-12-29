import { useTranslation } from 'react-i18next';
import { Meter, useInstances, type WidgetProps } from '@ologicos/sdk';
import { minutes, toneOf, toneText, useStatus } from './api';

export default function Widget({ instanceId, compact = false }: WidgetProps) {
  const { t } = useTranslation('mod:ups');
  const { data: instances = [] } = useInstances('ups');
  const { data } = useStatus(instanceId ?? null);
  const tone = toneOf(data);
  const reading = data?.reading;
  const runtime = minutes(reading?.runtimeSec);
  const state = data?.lost ? 'lost' : data?.onBattery ? 'battery' : reading ? 'mains' : 'unknown';
  return (
    <div className={`flex h-full flex-col gap-2 text-hud-text ${compact ? 'p-2' : 'p-3'}`} data-testid="ups-widget">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate font-medium">{instances.find((i) => i.id === instanceId)?.name ?? '—'}</span>
        <span className={toneText[tone]}>{t(`state.${state}`)}</span>
      </div>
      <p className={`text-3xl tabular-nums ${toneText[tone]}`}>{reading?.charge ?? '—'}<span className="ml-1 text-sm text-hud-muted">%</span></p>
      {!compact && reading?.charge !== null && reading?.charge !== undefined && <Meter value={reading.charge} label={t('charge')} />}
      <p className="text-xs text-hud-muted">
        {t('runtime')} {runtime === null ? '—' : t('minutes', { count: runtime })} · {t('load')} {reading?.load ?? '—'} %
      </p>
    </div>
  );
}
