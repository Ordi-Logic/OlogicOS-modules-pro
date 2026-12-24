import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, inputClass } from '@ologicos/sdk';

/** Confirmation d'une action qui coupe ou détruit ; `expect` exige de retaper un nom. */
export default function ConfirmDialog({ title, warning, confirmLabel, expect, busy, onConfirm, onCancel }: {
  title: string; warning: string; confirmLabel: string; expect?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const { t } = useTranslation('mod:vmware-esxi');
  const [typed, setTyped] = useState('');
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-hud-bg/70 p-4">
      <div className="w-full max-w-md rounded-md border border-hud-danger bg-hud-surface p-4 shadow-hud-glow">
        <h3 className="mb-2 text-hud-danger">{title}</h3>
        <p className="mb-4 text-sm">{warning}</p>
        {expect !== undefined && (
          <label className="mb-4 flex flex-col gap-1 text-sm"><span className="hud-label">{t('confirm.type', { name: expect })}</span>
            <input className={inputClass} aria-label={t('confirm.typeLabel')} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onCancel}>{t('cancel')}</Button>
          <Button variant="primary" disabled={busy || (expect !== undefined && typed !== expect)} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}
