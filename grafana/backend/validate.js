// Entrées non fiables : listes blanches. Toute erreur porte le code `invalid_input`.
import { GrafanaError } from './client.js';

export const bad = (code = 'invalid_input') => new GrafanaError(code);
const match = (re) => (v) => { if (typeof v !== 'string' || !re.test(v)) throw bad(); return v; };

export const uid = match(/^[A-Za-z0-9_-]{1,64}$/);
export const pluginId = match(/^[a-z0-9][a-z0-9-]{0,99}$/);
export const unit = match(/^[A-Za-z0-9][A-Za-z0-9@_.-]{0,127}$/);
export const container = match(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/);
export const id = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw bad(); return n; };

export const ROLES = ['Viewer', 'Editor', 'Admin', 'None'];
export const role = (v) => { if (!ROLES.includes(v)) throw bad(); return v; };

/** Texte d'une ligne, non vide. */
export const text = (v, max = 190) => {
  const s = typeof v === 'string' ? v.trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!s || s.length > max || /[\u0000-\u001f\u007f]/.test(s)) throw bad();
  return s;
};
export const password = (v) => { if (typeof v !== 'string' || v.length < 4 || v.length > 256) throw bad(); return v; };
export const object = (v) => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(); return v; };
