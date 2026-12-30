// Écritures partagées par les routes HTTP et les outils MCP : périmètre, verrou, audit (sans secret), événement.
import { GtError, branch, positiveInt, repoName, scopedRepo, secretName, text, username, webhookUrl, owner as checkOwner } from './validate.js';
import { pickRepo } from './read.js';
import { audit, stateOf, withLock } from './state.js';

const s = (v, n = 200) => (v === null || v === undefined ? null : String(v).slice(0, n));

/** Exécute `fn` sous verrou et journalise le résultat (code d'erreur seulement). La prochaine collecte relit le dépôt. */
async function audited({ ctx, instance, user }, action, target, fn) {
  try {
    const r = await withLock(instance.id, fn);
    await audit(ctx, instance, action, target, 'ok', user);
    const st = stateOf(instance.id);
    const entry = st.repos.get(target.split(/[#:@ ]/)[0]);
    if (entry) entry.at = 0; else st.listedAt = 0;
    return r;
  } catch (e) {
    await audit(ctx, instance, action, target, e.code ?? 'error', user);
    throw e;
  }
}

const scope = (env, repo) => { const r = scopedRepo(env.instance.config, repo); return { full: r.full, path: `repos/${r.owner}/${r.name}` }; };

/** Scopes d'administration : désactivés tant que l'instance ne les autorise pas explicitement. */
export function assertAdminEnabled(instance) {
  if (instance.config.allowAdministration !== true) throw new GtError('ADMIN_DISABLED');
}
const adminScope = (env, repo) => { assertAdminEnabled(env.instance); return scope(env, repo); };

// ── Actions courantes ─────────────────────────────────────────────────────────────────────────
async function requireFeature(env, name) {
  if (!(await env.api.features())[name]) throw new GtError('UNSUPPORTED');
}
export async function rerunWorkflow(env, repo, runId, { failedOnly = false } = {}) {
  const r = scope(env, repo); const id = positiveInt(runId);
  return audited(env, 'workflow.rerun', `${r.full}#${id}`, async () => { await requireFeature(env, 'rerun'); await env.api.write('POST', `${r.path}/actions/runs/${id}/${failedOnly ? 'rerun-failed-jobs' : 'rerun'}`, {}); return { ok: true }; });
}
export async function cancelWorkflow(env, repo, runId) {
  const r = scope(env, repo); const id = positiveInt(runId);
  return audited(env, 'workflow.cancel', `${r.full}#${id}`, async () => { await requireFeature(env, 'cancel'); await env.api.write('POST', `${r.path}/actions/runs/${id}/cancel`, {}); return { ok: true }; });
}
/** Gitea attend des identifiants de labels : les noms sont résolus parmi ceux du dépôt et de son organisation. */
async function labelIds(api, path, ownerName, names) {
  if (!names.length) return [];
  const known = (await api.list(`${path}/labels`, {}, { max: 200 })).items;
  try { known.push(...(await api.list(`orgs/${ownerName}/labels`, {}, { max: 200 })).items); }
  catch (e) { if (!['NOT_FOUND', 'FORBIDDEN'].includes(e.code)) throw e; } // compte personnel, ou jeton sans accès à l'organisation
  return names.map((n) => known.find((l) => String(l.name).toLowerCase() === n.toLowerCase())?.id ?? fail('invalid_label'));
}
const fail = (code) => { throw new GtError(code); };
export async function createIssue(env, repo, { title, body, labels }) {
  const r = scope(env, repo);
  const json = { title: text(title, 256, { required: true }), body: text(body, 60_000) };
  const names = (labels ?? []).slice(0, 10).map((l) => text(l, 50, { required: true }));
  return audited(env, 'issue.create', r.full, async () => {
    const ids = await labelIds(env.api, r.path, r.full.split('/')[0], names);
    const i = await env.api.write('POST', `${r.path}/issues`, { ...json, ...(ids.length ? { labels: ids } : {}) });
    return { ok: true, number: i.number, url: s(i.html_url, 500) };
  });
}
export async function commentIssue(env, repo, number, body) {
  const r = scope(env, repo); const n = positiveInt(number); const json = { body: text(body, 60_000, { required: true }) };
  return audited(env, 'issue.comment', `${r.full}#${n}`, async () => { await env.api.write('POST', `${r.path}/issues/${n}/comments`, json); return { ok: true }; });
}
export async function closeIssue(env, repo, number) {
  const r = scope(env, repo); const n = positiveInt(number);
  return audited(env, 'issue.close', `${r.full}#${n}`, async () => { await env.api.write('PATCH', `${r.path}/issues/${n}`, { state: 'closed' }); return { ok: true }; });
}
export async function mergePull(env, repo, number, { method = 'merge' } = {}) {
  const r = scope(env, repo); const n = positiveInt(number);
  if (!['merge', 'squash', 'rebase'].includes(method)) throw new GtError('invalid_input');
  return audited(env, 'pull.merge', `${r.full}#${n}`, async () => { await env.api.write('POST', `${r.path}/pulls/${n}/merge`, { do: method }); return { ok: true }; });
}

// ── Administration ────────────────────────────────────────────────────────────────────────────
const REPO_SETTINGS = { description: 'description', homepage: 'website', private: 'private', hasIssues: 'has_issues', hasWiki: 'has_wiki', hasProjects: 'has_projects', allowMergeCommit: 'allow_merge_commits', allowSquashMerge: 'allow_squash_merge', allowRebaseMerge: 'allow_rebase', deleteBranchOnMerge: 'default_delete_branch_after_merge', defaultBranch: 'default_branch' };

export async function createRepo(env, { name, organization, description, private: isPrivate = true, autoInit = true }) {
  assertAdminEnabled(env.instance);
  const only = String(env.instance.config.owner ?? '').trim();
  if (only && organization && organization.toLowerCase() !== only.toLowerCase()) throw new GtError('NOT_FOUND');
  const target = organization || only ? checkOwner(organization || only) : '';
  const json = { name: repoName(name), description: text(description, 350), private: isPrivate !== false, auto_init: autoInit !== false };
  return audited(env, 'repo.create', `${target || '~'}/${json.name}`, async () => {
    // Sans organisation, ou si le propriétaire est le compte du jeton : dépôt personnel.
    const personal = !target || (await env.api.get('user'))?.login?.toLowerCase() === target.toLowerCase();
    return { ok: true, repo: pickRepo(await env.api.write('POST', personal ? 'user/repos' : `orgs/${target}/repos`, json), env.api.base) };
  });
}
export async function updateRepo(env, repo, settings) {
  const r = adminScope(env, repo);
  const json = {};
  for (const [k, v] of Object.entries(settings ?? {})) {
    if (!REPO_SETTINGS[k] || v === undefined) continue;
    if (k === 'defaultBranch') json[REPO_SETTINGS[k]] = branch(v);
    else if (k === 'description' || k === 'homepage') json[REPO_SETTINGS[k]] = text(v, 350);
    else if (typeof v === 'boolean') json[REPO_SETTINGS[k]] = v;
    else throw new GtError('invalid_input');
  }
  if (!Object.keys(json).length) throw new GtError('invalid_input');
  return audited(env, 'repo.update', `${r.full} ${Object.keys(json).join(',')}`, async () => ({ ok: true, repo: pickRepo(await env.api.write('PATCH', r.path, json), env.api.base) }));
}
export async function setArchived(env, repo, archived) {
  const r = adminScope(env, repo);
  return audited(env, archived ? 'repo.archive' : 'repo.unarchive', r.full, async () => { await env.api.write('PATCH', r.path, { archived: archived === true }); stateOf(env.instance.id).listedAt = 0; return { ok: true }; });
}

async function currentProtection(api, path) {
  try { return await api.get(path); } catch (e) { if (e.code === 'NOT_FOUND') return null; throw e; }
}
const summary = (p) => (p ? {
  requiredReviews: Number(p.required_approvals) || 0,
  requiredChecks: p.enable_status_check ? (p.status_check_contexts ?? []).slice(0, 50).map((c) => s(c)) : null,
  enforceAdmins: p.block_admin_merge_override === true, allowForcePushes: p.enable_force_push === true, allowDeletions: p.enable_deletion === true,
} : null);
const rulePath = (repoPath, name) => `${repoPath}/branch_protections/${encodeURIComponent(branch(name))}`;

/** Règle portant le nom de la branche. La mise à jour est partielle : les réglages non exposés restent en place. */
export async function setProtection(env, repo, branchName, { requiredReviews, requiredChecks, enforceAdmins }) {
  const r = adminScope(env, repo);
  const path = rulePath(r.path, branchName);
  if (requiredReviews !== undefined && requiredReviews !== null && !(Number.isInteger(requiredReviews) && requiredReviews >= 0 && requiredReviews <= 6)) throw new GtError('invalid_input');
  const checks = Array.isArray(requiredChecks) ? requiredChecks.slice(0, 50).map((c) => text(c, 200, { required: true })) : requiredChecks;
  const json = {
    ...(requiredReviews !== undefined ? { required_approvals: requiredReviews ?? 0 } : {}),
    ...(checks !== undefined ? { enable_status_check: checks !== null, status_check_contexts: checks ?? [] } : {}),
    ...(enforceAdmins !== undefined ? { block_admin_merge_override: enforceAdmins === true } : {}),
  };
  return audited(env, 'protection.set', `${r.full}@${branchName}`, async () => {
    const cur = await currentProtection(env.api, path);
    // Règle neuve : sans revue exigée, le push direct reste permis (Gitea le bloque par défaut).
    const saved = cur ? await env.api.write('PATCH', path, json)
      : await env.api.write('POST', `${r.path}/branch_protections`, { rule_name: branchName, enable_push: !(requiredReviews > 0), ...json });
    return { ok: true, protection: summary(saved) };
  });
}
export async function removeProtection(env, repo, branchName) {
  const r = adminScope(env, repo);
  const path = rulePath(r.path, branchName);
  return audited(env, 'protection.remove', `${r.full}@${branchName}`, async () => { await env.api.write('DELETE', path); return { ok: true }; });
}

const PERMISSIONS = ['read', 'write', 'admin'];
export async function addCollaborator(env, repo, user, permission = 'write') {
  const r = adminScope(env, repo); const u = username(user);
  if (!PERMISSIONS.includes(permission)) throw new GtError('invalid_input');
  return audited(env, 'collaborator.add', `${r.full}:${u}=${permission}`, async () => { await env.api.write('PUT', `${r.path}/collaborators/${u}`, { permission }); return { ok: true }; });
}
export async function removeCollaborator(env, repo, user) {
  const r = adminScope(env, repo); const u = username(user);
  return audited(env, 'collaborator.remove', `${r.full}:${u}`, async () => { await env.api.write('DELETE', `${r.path}/collaborators/${u}`); return { ok: true }; });
}

/** Gitea reçoit la valeur telle quelle (TLS seul la protège) et la chiffre de son côté. */
export async function setSecret(env, repo, name, value) {
  const r = adminScope(env, repo); const n = secretName(name); const v = text(value, 48_000, { required: true });
  return audited(env, 'secret.set', `${r.full}:${n}`, async () => { await env.api.write('PUT', `${r.path}/actions/secrets/${n}`, { data: v }); return { ok: true, name: n }; });
}
export async function deleteSecret(env, repo, name) {
  const r = adminScope(env, repo); const n = secretName(name);
  return audited(env, 'secret.delete', `${r.full}:${n}`, async () => { await env.api.write('DELETE', `${r.path}/actions/secrets/${n}`); return { ok: true }; });
}

export async function createWebhook(env, repo, { url, events, secret }) {
  const r = adminScope(env, repo); const target = webhookUrl(url);
  const list = events?.length ? events.slice(0, 30) : ['push'];
  if (!list.every((e) => typeof e === 'string' && /^[a-z_]{1,50}$/.test(e))) throw new GtError('invalid_input');
  const config = { url: target, content_type: 'json', ...(secret ? { secret: text(secret, 200) } : {}) };
  // Seul l'hôte est journalisé : le chemin d'une URL de webhook contient souvent un jeton.
  return audited(env, 'webhook.create', `${r.full} ${new URL(target).host}`, async () => { const h = await env.api.write('POST', `${r.path}/hooks`, { type: 'gitea', active: true, events: list, config }); return { ok: true, id: h.id }; });
}
export async function deleteWebhook(env, repo, hookId) {
  const r = adminScope(env, repo); const id = positiveInt(hookId);
  return audited(env, 'webhook.delete', `${r.full}#${id}`, async () => { await env.api.write('DELETE', `${r.path}/hooks/${id}`); return { ok: true }; });
}

/** Vue d'administration d'un dépôt (lecture) : chaque section vaut `null` si le jeton n'y a pas accès. */
export async function getAdministration(env, repo) {
  const r = scope(env, repo);
  const soft = async (fn) => { try { return await fn(); } catch (e) { if (['NOT_FOUND', 'FORBIDDEN', 'conflict'].includes(e.code)) return null; throw e; } };
  const info = await env.api.get(r.path);
  const def = info.default_branch;
  // La liste ne porte pas le niveau d'accès : une requête par collaborateur.
  const collaborators = await soft(async () => {
    const out = [];
    for (const c of (await env.api.list(`${r.path}/collaborators`, {}, { max: 50 })).items) {
      const login = s(c.login, 40);
      const p = await soft(() => env.api.get(`${r.path}/collaborators/${username(login)}/permission`));
      out.push({ login, role: s(p?.permission, 20) });
    }
    return out;
  });
  const secrets = await soft(async () => (await env.api.list(`${r.path}/actions/secrets`, {}, { max: 100 })).items.map((x) => ({ name: s(x.name, 100), updatedAt: s(x.created_at, 30) })));
  // URL de webhook réduite à l'hôte : chemin, requête et fragments peuvent porter des jetons.
  const webhooks = await soft(async () => (await env.api.list(`${r.path}/hooks`, {}, { max: 50 })).items.map((h) => ({ id: h.id, host: hostOf(h.config?.url), events: (h.events ?? []).slice(0, 30), active: h.active === true })));
  const protection = def ? await soft(async () => summary(await currentProtection(env.api, rulePath(r.path, def)))) : null;
  return {
    repo: pickRepo(info, env.api.base), branch: s(def),
    settings: Object.fromEntries(Object.entries(REPO_SETTINGS).map(([k, gt]) => [k, info[gt] ?? null])),
    protection, collaborators, secrets, webhooks, adminEnabled: env.instance.config.allowAdministration === true,
  };
}
function hostOf(url) { try { return new URL(url).host; } catch { return null; } }
