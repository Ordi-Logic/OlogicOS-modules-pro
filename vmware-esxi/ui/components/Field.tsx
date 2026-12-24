import type { ReactNode } from 'react';

export default function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1 text-sm ${className}`}><span className="hud-label">{label}</span>{children}</label>;
}
