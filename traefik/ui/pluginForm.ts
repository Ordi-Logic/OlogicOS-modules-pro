// Formulaire déduit de l'exemple du catalogue : il n'existe aucun schéma, seulement la forme d'une configuration type.
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };
export type Kind = 'section' | 'text' | 'number' | 'boolean' | 'list' | 'json';

export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
/** Tables à clés libres (en-têtes, variables…) : les clés de l'exemple sont fictives, on les saisit en JSON. */
const FREE_KEYS = /headers|labels|env|map$/i;
export const SENSITIVE = /pass|secret|token|key|credential/i;

/** Nature d'un champ : la valeur saisie prime sur celle de l'exemple. */
export function kindOf(key: string, value: Json | undefined, sample: Json | undefined): Kind {
  const v = value ?? sample;
  if (Array.isArray(v)) return v.every((x) => x !== null && typeof x !== 'object') ? 'list' : 'json';
  if (isObj(v)) return FREE_KEYS.test(key) || !Object.keys({ ...(isObj(sample) ? sample : {}), ...v }).length ? 'json' : 'section';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  return 'text';
}

/** Écrit (ou retire si `value` est indéfinie) une valeur ; les sections devenues vides disparaissent. */
export function setAt(obj: Obj, path: string[], value: Json | undefined): Obj {
  const [k, ...rest] = path;
  const out = { ...obj };
  let next: Json | undefined = value;
  if (rest.length) {
    const child = setAt(isObj(out[k]) ? (out[k] as Obj) : {}, rest, value);
    next = Object.keys(child).length ? child : undefined;
  }
  if (next === undefined) delete out[k]; else out[k] = next;
  return out;
}

/** À l'enregistrement : lignes vides des listes retirées, listes de nombres reconverties. */
export function cleanLists(config: Obj, sample: Json | undefined): Obj {
  return Object.fromEntries(Object.entries(config).flatMap(([k, v]): [string, Json][] => {
    const s = isObj(sample) ? sample[k] : undefined;
    if (isObj(v)) return [[k, cleanLists(v, s)]];
    if (!Array.isArray(v) || v.some((x) => typeof x === 'object')) return [[k, v]];
    const items = v.filter((x) => x !== '');
    const numeric = Array.isArray(s) && s.length > 0 && s.every((x) => typeof x === 'number');
    return items.length ? [[k, numeric ? items.map((x) => (Number.isFinite(Number(x)) ? Number(x) : x)) : items]] : [];
  }));
}
