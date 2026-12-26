import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, apiFetch } from '@ologicos/sdk';
import { API, TONE, useShield, type Accepted as Item, type Finding } from './useShield';

/** Risques acceptés (administrateur) : ce qui est masqué, pourquoi, et comment le rétablir. */
export default function Accepted({ describe, onChange }: { describe: (f: Finding) => string; onChange: () => unknown }) {
  const { t, i18n } = useTranslation('mod:security-shield');
  const { data, error, reload } = useShield<{ accepted: Item[] }>('/accepted');
  const [failed, setFailed] = useState(false);
  const restore = async (ruleId: string) => {
    setFailed(false);
    try { await apiFetch(`${API}/accepted/${ruleId}`, { method: 'DELETE' }); await Promise.all([reload(), onChange()]); } catch { setFailed(true); }
  };
  if (error) return <p className="text-hud-danger" role="alert">{t('loadError')}</p>;
  if (!data) return null;
  return (
    <>
      {failed && <p className="text-hud-danger" role="alert">{t('errors.generic')}</p>}
      {!data.accepted.length && <p className="text-hud-muted">{t('accept.none')}</p>}
      <ul>
        {data.accepted.map(({ ruleId, scope, by, at, finding: f }) => (
          <li key={f.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-hud-border/50 py-2 last:border-0">
            <div className="min-w-0 flex-1">
              <p><span className={`mr-2 font-mono text-xs uppercase ${TONE[f.severity]}`}>{t(`severity.${f.severity}`)}</span>{describe(f)}</p>
              <p className="text-xs text-hud-muted">{[f.host, f.source].filter(Boolean).join(' · ')}</p>
              <p className="text-xs text-hud-muted">{t(`accept.scope.${scope}`)} · {t('accept.by', { name: by, date: new Date(at).toLocaleString(i18n.language) })}</p>
            </div>
            <Button onClick={() => restore(ruleId)}>{t('accept.restore')}</Button>
          </li>
        ))}
      </ul>
    </>
  );
}
