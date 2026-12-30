import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Modal, inputClass } from '@ologicos/sdk';
import { useErrText } from '../useGrafana';

export function ListState({ loading, error, empty }: { loading: boolean; error: string | null; empty: boolean }) {
  const { t } = useTranslation('mod:grafana');
  const errText = useErrText();
  if (error) return <p role="alert" className="text-sm text-hud-danger">{errText(error)}</p>;
  if (loading) return <p className="text-sm text-hud-muted">{t('loading')}</p>;
  return empty ? <p className="text-sm text-hud-muted">{t('nothing')}</p> : null;
}

export function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-hud-primary">{title}</h3><div className="flex flex-wrap gap-2">{actions}</div></div>
      {children}
    </section>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-auto">
      <table className="w-full text-left text-sm">
        <thead><tr>{head.map((h, i) => <th key={i} className="hud-label px-2 py-1">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export const Row = ({ children }: { children: ReactNode }) => <tr className="border-t border-hud-border/50">{children}</tr>;
export const Cell = ({ children, className = '' }: { children?: ReactNode; className?: string }) => <td className={`px-2 py-1 align-middle ${className}`}>{children}</td>;

export interface Field { key: string; label: string; type?: 'text' | 'password' | 'number' | 'select' | 'checkbox'; options?: { value: string; label: string }[]; initial?: string | boolean; optional?: boolean }
export type Values = Record<string, string | boolean>;

/** Formulaire en fenêtre. `onSubmit` rend `true` pour fermer. Sans champ, c'est une confirmation. */
export function FormDialog({ title, warning, fields = [], confirmLabel, busy, onSubmit, onClose }: {
  title: string; warning?: string; fields?: Field[]; confirmLabel: string; busy?: boolean; onSubmit: (v: Values) => Promise<boolean>; onClose: () => void;
}) {
  const { t } = useTranslation('mod:grafana');
  const [v, setV] = useState<Values>(() => Object.fromEntries(fields.map((f) => [f.key, f.initial ?? (f.type === 'checkbox' ? false : f.type === 'select' ? f.options?.[0]?.value ?? '' : '')])));
  const missing = fields.some((f) => !f.optional && f.type !== 'checkbox' && !String(v[f.key]).trim());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!missing && await onSubmit(v)) onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        {warning && <p className="break-words text-sm">{warning}</p>}
        {fields.map((f) => (
          <label key={f.key} className={f.type === 'checkbox' ? 'flex items-center gap-2 text-sm' : 'flex flex-col gap-1 text-sm'}>
            {f.type === 'checkbox' ? (
              <><input type="checkbox" checked={v[f.key] === true} onChange={(e) => setV((c) => ({ ...c, [f.key]: e.target.checked }))} />{f.label}</>
            ) : (
              <><span className="hud-label">{f.label}</span>
                {f.type === 'select'
                  ? <select className={inputClass} value={String(v[f.key])} onChange={(e) => setV((c) => ({ ...c, [f.key]: e.target.value }))}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                  : <input className={inputClass} type={f.type ?? 'text'} autoComplete="off" value={String(v[f.key])} onChange={(e) => setV((c) => ({ ...c, [f.key]: e.target.value }))} />}
              </>
            )}
          </label>
        ))}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={busy || missing}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Une seule fenêtre ouverte à la fois par onglet. */
export interface Dialog { title: string; warning?: string; fields?: Field[]; confirmLabel: string; onSubmit: (v: Values) => Promise<boolean> }
export function useDialog(busy?: boolean) {
  const [d, open] = useState<Dialog | null>(null);
  return { open, node: d ? <FormDialog {...d} busy={busy} onClose={() => open(null)} /> : null };
}
