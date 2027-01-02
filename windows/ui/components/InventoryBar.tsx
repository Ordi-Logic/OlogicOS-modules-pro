import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';
import { errText } from '../useWindows';

/** En-tête commun des onglets d'inventaire : date du relevé, actualisation, erreur. */
export default function InventoryBar({ checkedAt, error, busy, canAct, onRefresh, children }: {
  checkedAt: string | null; error: string | null; busy: boolean; canAct: boolean; onRefresh: () => unknown; children?: ReactNode;
}) {
  const { t, i18n } = useTranslation('mod:windows');
  return (
    <div className="flex flex-wrap items-center gap-2">
      {children}
      <span className="ml-auto text-xs text-hud-muted">{checkedAt ? t('inventory.checkedAt', { date: new Date(checkedAt).toLocaleString(i18n.language) }) : t('inventory.never')}</span>
      <Button data-testid="win-inventory-refresh" disabled={!canAct || busy} onClick={onRefresh}>{busy ? t('inventory.refreshing') : t('inventory.refresh')}</Button>
      {error && <p role="alert" className="w-full text-sm text-hud-danger">{errText(t, error)}</p>}
    </div>
  );
}
