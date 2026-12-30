// Lecture d'un dépôt GitHub par le serveur OlogicOS (hôtes fixes). Le jeton n'est envoyé qu'à api.github.com, jamais à la
// machine cible ; les erreurs sont des codes, sans détail distant.
import { PmError, MAX_ZIP_BYTES } from './validate.js';

const API = 'https://api.github.com';
const ARCHIVE_HOST = 'codeload.github.com';
const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const REF = /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,199}$/;
const TOKEN = /^[A-Za-z0-9_]{20,255}$/;
const SHA = /^[0-9a-f]{40}$/;
const MAX_PACKAGE = 1024 * 1024;
/** Référence « dernière release publiée » (hors brouillons et préversions) ; `@` ne peut pas figurer dans un nom de référence. */
export const LATEST_RELEASE = '@release';

const fail = (code) => { throw new PmError(code); };
const REDIRECTS = [301, 302, 307, 308];
const location = (res) => { try { return new URL(res.headers.location); } catch { return fail('github_unreachable'); } };

export const gitRef = (v) => (typeof v === 'string' && REF.test(v) && !v.includes('..') && !v.includes('//') && !v.endsWith('/') ? v : fail('invalid_ref'));
export const gitToken = (v) => (v === undefined || v === null || v === '' ? null : typeof v === 'string' && TOKEN.test(v) ? v : fail('invalid_token'));

/** `owner/repo` ou `https://github.com/owner/repo[.git][/tree/<branche>]` → { repo, ref } ; `ref` explicite prioritaire. */
export function parseRepo(input, ref) {
  let path = String(input ?? '').trim();
  if (/^https?:/i.test(path)) {
    if (!/^https:\/\/(www\.)?github\.com\//i.test(path)) fail('invalid_repo');
    path = path.replace(/^https:\/\/(www\.)?github\.com\//i, '');
  }
  const [owner = '', name = '', ...rest] = path.replace(/\/+$/, '').split('/');
  const repo = name.replace(/\.git$/, '');
  if (!OWNER.test(owner) || !NAME.test(repo) || repo === '.' || repo === '..' || (rest.length && (rest[0] !== 'tree' || rest.length < 2))) fail('invalid_repo');
  const wanted = String(ref ?? '').trim() || rest.slice(1).join('/');
  return { repo: `${owner}/${repo}`, ref: wanted ? (wanted === LATEST_RELEASE ? wanted : gitRef(wanted)) : null };
}

async function send(ctx, { url, token, accept = 'application/vnd.github+json', ...opts }) {
  try {
    return await ctx.connectors.rest.request({
      url, timeoutMs: 15_000, ...opts,
      headers: { 'user-agent': 'OlogicOS-nodejs-pm2', accept, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
  } catch (e) {
    return fail(e?.code === 'TOO_LARGE' ? 'zip_too_big' : 'github_unreachable');
  }
}

/** Un dépôt renommé ou transféré répond 301 vers une autre adresse de l'API : suivie, avec le jeton, sur cet hôte seulement. */
async function request(ctx, opts) {
  let res = await send(ctx, opts);
  for (let i = 0; i < 2 && REDIRECTS.includes(res.status) && location(res).origin === API; i += 1) res = await send(ctx, { ...opts, url: location(res).href });
  return res;
}

function check(res, notFound = 'repo_not_found') {
  if (res.ok) return res;
  if (res.status === 401) return fail('github_auth');
  if (res.status === 429 || (res.status === 403 && String(res.headers['x-ratelimit-remaining']) === '0')) return fail('github_rate_limit');
  if (res.status === 403) return fail('github_auth');
  if (res.status === 404) return fail(notFound);
  if (res.status === 422) return fail('invalid_ref');
  return fail('github_unreachable');
}

const refPath = (ref) => ref.split('/').map(encodeURIComponent).join('/');

/** Branche (défaut : celle du dépôt), tag ou SHA → { ref, sha } ; `@release` → { ref, tag, sha }. */
export async function resolveCommit(ctx, { repo, ref, token }) {
  let name = ref;
  if (!name) {
    const r = check(await request(ctx, { url: `${API}/repos/${repo}`, token, responseType: 'json' }));
    name = gitRef(r.body?.default_branch);
  } else check(await request(ctx, { url: `${API}/repos/${repo}`, token, responseType: 'json' })); // distingue dépôt et référence introuvables
  let tag;
  if (name === LATEST_RELEASE) {
    const latest = check(await request(ctx, { url: `${API}/repos/${repo}/releases/latest`, token, responseType: 'json' }), 'no_release');
    tag = gitRef(latest.body?.tag_name);
  }
  // `tags/` : une branche du même nom ne doit pas l'emporter sur le tag de la release.
  const r = check(await request(ctx, { url: `${API}/repos/${repo}/commits/${refPath(tag ? `tags/${tag}` : name)}`, token, accept: 'application/vnd.github.sha', responseType: 'text' }), 'invalid_ref');
  const sha = String(r.body).trim();
  if (!SHA.test(sha)) fail('github_unreachable');
  return { ref: name, sha, ...(tag ? { tag } : {}) };
}

/** `package.json` de la racine à ce commit. */
export async function readPackage(ctx, { repo, sha, token }) {
  const r = check(await request(ctx, { url: `${API}/repos/${repo}/contents/package.json?ref=${sha}`, token, accept: 'application/vnd.github.raw+json', responseType: 'text', maxBytes: MAX_PACKAGE }), 'no_package_json');
  let pkg;
  try { pkg = JSON.parse(String(r.body).replace(/^\uFEFF/, '')); } catch { fail('not_node_project'); }
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) fail('not_node_project');
  return pkg;
}

/** Archive ZIP du commit. La redirection de GitHub est suivie une fois, sans l'en-tête d'autorisation. */
export async function downloadZip(ctx, { repo, sha, token }) {
  const opts = { responseType: 'buffer', maxBytes: MAX_ZIP_BYTES, timeoutMs: 120_000 };
  let res = await request(ctx, { url: `${API}/repos/${repo}/zipball/${sha}`, token, ...opts });
  if (REDIRECTS.includes(res.status)) {
    const target = location(res);
    if (target.protocol !== 'https:' || target.hostname !== ARCHIVE_HOST || target.port || target.username) fail('github_unreachable');
    res = await send(ctx, { url: target.href, ...opts });
  }
  return check(res).body;
}
