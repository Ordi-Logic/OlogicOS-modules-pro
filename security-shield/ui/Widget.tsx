import { useTranslation } from 'react-i18next';
import { Button, useOpenWorkspace, type WidgetProps } from '@ologicos/sdk';
import { SEVERITIES, TONE, scoreTone, useShield, type Summary } from './useShield';

/** Score et nombre de constats par gravité. Un score absent n'est jamais présenté comme un bon score. */
export default function Widget({ instanceId, compact = false }: WidgetProps) {
  const { t } = useTranslation('mod:security-shield');
  const open = useOpenWorkspace();
  const { data, error } = useShield<Summary>('/summary');
  return (
    <div className={`flex h-full flex-col gap-2 ${compact ? 'p-2 text-xs' : 'p-3 text-sm'} text-hud-text`}>
      <div className="flex min-h-0 flex-1 items-center justify-between gap-3">
        <div>
          <div className={`font-mono text-4xl ${scoreTone(data?.score ?? null)}`}>{data?.score ?? '—'}</div>
          <div className="text-xs text-hud-muted">{t('score.label')}</div>
        </div>
        {data && (
          <dl className="grid grid-cols-[auto_auto] gap-x-3 text-xs">
            {SEVERITIES.map((s) => <div key={s} className="contents"><dt className="text-hud-muted">{t(`severity.${s}`)}</dt><dd className={`text-right font-mono ${data.counts[s] ? TONE[s] : 'text-hud-muted'}`}>{data.counts[s]}</dd></div>)}
          </dl>
        )}
      </div>
      {error && <p className="text-xs text-hud-danger">{t('loadError')}</p>}
      {data?.degraded && <p className="text-xs text-hud-warn">{t('degraded')}</p>}
      <Button onClick={() => open('security-shield', { instanceId, w: 1000, h: 700 })}>{t('widget.open')}</Button>
    </div>
  );
}
