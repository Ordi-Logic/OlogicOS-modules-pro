// Validation stricte de tout ce qui entre dans un chemin ou un corps de requête Gitea.
export class GtError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}
const fail = (code = 'invalid_input') => { throw new GtError(code); };

// Gitea autorise « . » et « _ » dans les noms de compte et d'organisation.
const OWNER = /^(?!.*\.\.)[A-Za-z0-9](?:[A-Za-z0-9._-]{0,39})$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

export const owner = (v) => (typeof v === 'string' && OWNER.test(v) ? v : fail('invalid_owner'));
export const username = (v) => (typeof v === 'string' && OWNER.test(v) ? v : fail('invalid_user'));
export const repoName = (v) => (typeof v === 'string' && NAME.test(v) && v !== '.' && v !== '..' ? v : fail('invalid_repo'));
export const positiveInt = (v) => (Number.isSafeInteger(v) && v > 0 ? v : fail());
export const branch = (v) => (typeof v === 'string' && v.length <= 200 && /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(v) && !v.includes('..') && !v.includes('//') && !v.endsWith('/') ? v : fail('invalid_branch'));
export const branchPath = (v) => branch(v).split('/').map(encodeURIComponent).join('/');
export const secretName = (v) => (typeof v === 'string' && SECRET_NAME.test(v) && !/^(GITHUB|GITEA)_/i.test(v) ? v.toUpperCase() : fail('invalid_secret_name'));
export const text = (v, max, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') return required ? fail() : '';
  return typeof v === 'string' && v.length <= max ? v : fail();
};

export function webhookUrl(v) {
  let u;
  try { u = new URL(String(v)); } catch { return fail('invalid_url'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.href.length > 2048) return fail('invalid_url');
  return u.href;
}

/** « owner/nom » → { owner, name, full }. */
export function parseRepo(v) {
  const parts = typeof v === 'string' ? v.trim().split('/') : [];
  if (parts.length !== 2) return fail('invalid_repo');
  const o = owner(parts[0]); const n = repoName(parts[1]);
  return { owner: o, name: n, full: `${o}/${n}` };
}

export const repoFilter = (cfg) => String(cfg.repos ?? '').split(/[\s,;]+/).filter(Boolean);

/** Dépôt demandé, borné au périmètre de l'instance (propriétaire et filtre) : hors périmètre = introuvable. */
export function scopedRepo(cfg, value) {
  const r = parseRepo(value);
  const only = String(cfg.owner ?? '').trim().toLowerCase();
  if (only && r.owner.toLowerCase() !== only) return fail('NOT_FOUND');
  const filter = repoFilter(cfg).map((x) => x.toLowerCase());
  if (filter.length && !filter.includes(r.full.toLowerCase())) return fail('NOT_FOUND');
  return r;
}
