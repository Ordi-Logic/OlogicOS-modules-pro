const SECRET_KEY = /pass|secret|token|api[-_ ]?key|credential|authorization|community|cookie|private/i;
export const MASK = '********';

const SECRET_TEXT = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  [/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${MASK}`],
  [/(:\/\/[^\s/:@]+:)[^\s/@]+(@)/g, `$1${MASK}$2`],
  [/((?:pass(?:word|wd)?|pwd|secret|token|api[-_]?key|authorization|credential)s?["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, `$1${MASK}`],
];
/** Message d'erreur (texte libre) : secrets masqués puis borné. `redact` ne masque que les clés d'objets. */
export const redactText = (text, max = 300) => SECRET_TEXT.reduce((s, [re, by]) => s.replace(re, by), String(text ?? '')).slice(0, max);

/** Copie expurgée : clés sensibles masquées, chaînes et profondeur bornées. */
export function redact(value, depth = 0) {
  if (depth > 8) return '[…]';
  if (typeof value === 'string') return value.length > 2000 ? `${value.slice(0, 2000)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 100)) out[k] = SECRET_KEY.test(k) ? MASK : redact(v, depth + 1);
    return out;
  }
  return value;
}

/** Expurge puis borne la taille sérialisée ; au-delà, on garde un aperçu texte. */
export function bound(value, maxChars) {
  const r = redact(value);
  let s;
  try { s = JSON.stringify(r); } catch { return { truncated: true, preview: '[non sérialisable]' }; }
  if (s === undefined || s.length <= maxChars) return r;
  return { truncated: true, preview: s.slice(0, maxChars) };
}
