import type { ReactNode } from 'react';
import { ConfirmDialog as SharedConfirm } from '@ologicos/sdk';

export interface Pending { title: string; warning: string; confirmLabel: string; run: () => Promise<unknown> }

/** Confirmation avant toute écriture irréversible ou sensible. */
export function ConfirmDialog({ pending, busy, onClose }: { pending: Pending; busy: boolean; onClose: () => void }) {
  return <SharedConfirm title={pending.title} warning={pending.warning} confirmLabel={pending.confirmLabel} busy={busy} onConfirm={() => pending.run().then(onClose)} onCancel={onClose} />;
}

export const Ext = ({ href, children }: { href: string | null; children: ReactNode }) =>
  (href ? <a href={href} target="_blank" rel="noreferrer noopener" className="text-hud-primary hover:underline">{children}</a> : <span>{children}</span>);

export { DataTable as Table } from '@ologicos/sdk';
