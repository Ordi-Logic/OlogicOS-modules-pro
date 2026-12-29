import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@ologicos/sdk';

export interface Pending { title: string; warning: string; confirmLabel: string; run: () => Promise<unknown> }

/** Confirmation avant toute écriture irréversible ou sensible. */
export function ConfirmDialog({ pending, busy, onClose }: { pending: Pending; busy: boolean; onClose: () => void }) {
  const { t } = useTranslation('mod:github');
  return (
    <div role="dialog" aria-modal="true" aria-label={pending.title} className="fixed inset-0 z-50 flex items-center justify-center bg-hud-bg/70 p-4">
      <div className="w-full max-w-md rounded-md border border-hud-accent bg-hud-surface p-4 shadow-hud-glow">
        <h3 className="mb-2 text-hud-primary">{pending.title}</h3>
        <p className="mb-4 break-words text-sm">{pending.warning}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void pending.run().then(onClose)} autoFocus>{pending.confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}

export const Ext = ({ href, children }: { href: string | null; children: ReactNode }) =>
  (href ? <a href={href} target="_blank" rel="noreferrer noopener" className="text-hud-primary hover:underline">{children}</a> : <span>{children}</span>);

export function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  if (!children.length) return <p className="text-sm text-hud-muted">{empty}</p>;
  return (
    <div className="overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="hud-label"><tr>{head.map((h, i) => <th key={i} className="p-1">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
