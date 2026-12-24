import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inputClass } from '@ologicos/sdk';
import { isObj, kindOf, SENSITIVE, type Json, type Obj } from './pluginForm';

/** Valeur composée (liste d'objets, table à clés libres) saisie en JSON ; vide = option absente. */
function JsonInput({ label, value, sample, onChange, onInvalid }: { label: string; value: Json | undefined; sample: Json | undefined; onChange: (v: Json | undefined) => void; onInvalid: (bad: boolean) => void }) {
  const [text, setText] = useState(value === undefined ? '' : JSON.stringify(value, null, 2));
  const [bad, setBad] = useState(false);
  const edit = (next: string) => {
    setText(next);
    let parsed: Json | undefined;
    let failed = false;
    if (next.trim()) { try { parsed = JSON.parse(next) as Json; } catch { failed = true; } }
    setBad(failed); onInvalid(failed);
    if (!failed) onChange(parsed);
  };
  return <textarea className={`${inputClass} font-mono text-xs ${bad ? 'border-hud-danger' : ''}`} rows={3} aria-label={label} aria-invalid={bad} placeholder={sample === undefined ? '' : JSON.stringify(sample)} value={text} onChange={(e) => edit(e.target.value)} />;
}

interface Props { sample: Json | undefined; value: Obj; path?: string[]; onChange: (path: string[], v: Json | undefined) => void; onInvalid: (path: string, bad: boolean) => void }

/** Un champ par option de l'exemple ou de la configuration enregistrée ; l'exemple n'est qu'une indication. */
export default function PluginFields({ sample, value, path = [], onChange, onInvalid }: Props) {
  const { t } = useTranslation('mod:traefik');
  const keys = [...new Set([...Object.keys(isObj(sample) ? sample : {}), ...Object.keys(value)])];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {keys.map((key) => {
        const s = isObj(sample) ? sample[key] : undefined;
        const v = value[key];
        const here = [...path, key];
        const label = here.join('.');
        const kind = kindOf(key, v, s);
        if (kind === 'section') {
          return (
            <fieldset key={key} className="border border-hud-border p-2 sm:col-span-2">
              <legend className="px-1 text-xs font-semibold">{key}</legend>
              <PluginFields sample={s} value={isObj(v) ? v : {}} path={here} onChange={onChange} onInvalid={onInvalid} />
            </fieldset>
          );
        }
        const set = (next: Json | undefined) => onChange(here, next);
        const hint = s === undefined || typeof s === 'object' ? '' : String(s);
        return (
          <div key={key} className={`flex min-w-0 flex-col gap-1 text-xs ${kind === 'json' ? 'sm:col-span-2' : ''}`}>
            <span className="font-semibold text-hud-primary">{key}</span>
            {kind === 'boolean' && (
              <select className={inputClass} aria-label={label} value={v === undefined ? '' : String(v)} onChange={(e) => set(e.target.value ? e.target.value === 'true' : undefined)}>
                <option value="">—</option><option value="true">{t('plugins.yes')}</option><option value="false">{t('plugins.no')}</option>
              </select>
            )}
            {(kind === 'text' || kind === 'number') && (
              <input className={inputClass} aria-label={label} autoComplete="new-password" type={kind === 'number' ? 'number' : SENSITIVE.test(key) ? 'password' : 'text'} step="any" placeholder={hint}
                value={v === undefined || v === null ? '' : String(v)} onChange={(e) => set(e.target.value === '' ? undefined : kind === 'number' ? Number(e.target.value) : e.target.value)} />
            )}
            {kind === 'list' && (
              <textarea className={inputClass} rows={3} aria-label={label} placeholder={Array.isArray(s) ? s.join('\n') : ''} value={Array.isArray(v) ? v.join('\n') : ''}
                onChange={(e) => set(e.target.value ? e.target.value.split('\n') : undefined)} />
            )}
            {kind === 'json' && <JsonInput label={label} value={v} sample={s} onChange={set} onInvalid={(bad) => onInvalid(label, bad)} />}
            {kind === 'list' && <span className="text-hud-muted">{t('plugins.listHint')}</span>}
          </div>
        );
      })}
    </div>
  );
}
