import { useTranslation } from 'react-i18next';
import { errText, type Snapshot } from '../useWindows';

/** Dernière collecte en échec : remplace les valeurs périmées par la date de la dernière donnée reçue. */
export default function Offline({ snapshot, lang, testId }: { snapshot: Snapshot; lang: string; testId: string }) {
  const { t } = useTranslation('mod:windows');
  const at = snapshot.lastOkAt ? new Date(snapshot.lastOkAt).toLocaleString(lang) : null;
  return (
    <div role="alert" data-testid={testId} className="rounded border border-hud-danger px-3 py-2 text-sm text-hud-danger">
      <p>{snapshot.status === 'down' ? t('header.offline') : t('header.failed')} — {errText(t, snapshot.error ?? 'error')}</p>
      <p className="text-xs text-hud-muted">{at ? t('header.lastData', { date: at }) : t('header.noData')}</p>
    </div>
  );
}
