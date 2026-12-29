// Écritures partagées par les routes HTTP et les outils MCP : périmètre, verrou, audit (sans secret), événement.
import { createRequire } from 'node:module';
import { GhError, branch, branchPath, positiveInt, repoName, scopedRepo, secretName, text, username, webhookUrl, owner as checkOwner } from './validate.js';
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
  if (instance.config.allowAdministration !== true) throw new GhError('ADMIN_DISABLED');
}
const adminScope = (env, repo) => { assertAdminEnabled(env.instance); return scope(env, repo); };

// ── Actions courantes ─────────────────────────────────────────────────────────────────────────
export async function rerunWorkflow(env, repo, runId, { failedOnly = false } = {}) {
  const r = scope(env, repo); const id = positiveInt(runId);
  return audited(env, 'workflow.rerun', `${r.full}#${id}`, async () => { await env.api.write('POST', `${r.path}/actions/runs/${id}/${failedOnly ? 'rerun-failed-jobs' : 'rerun'}`, {}); return { ok: true }; });
}
export async function cancelWorkflow(env, repo, runId) {
  const r = scope(env, repo); const id = positiveInt(runId);
  return audited(env, 'workflow.cancel', `${r.full}#${id}`, async () => { await env.api.write('POST', `${r.path}/actions/runs/${id}/cancel`, {}); return { ok: true }; });
}
export async function createIssue(env, repo, { title, body, labels }) {
  const r = scope(env, repo);
  const json = { title: text(title, 256, { required: true }), body: text(body, 60_000), ...(labels?.length ? { labels: labels.slice(0, 10).map((l) => text(l, 50, { required: true })) } : {}) };
  return audited(env, 'issue.create', r.full, async () => { const i = await env.api.write('POST', `${r.path}/issues`, json); return { ok: true, number: i.number, url: s(i.html_url, 500) }; });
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
  if (!['merge', 'squash', 'rebase'].includes(method)) throw new GhError('invalid_input');
  return audited(env, 'pull.merge', `${r.full}#${n}`, async () => { const m = await env.api.write('PUT', `${r.path}/pulls/${n}/merge`, { merge_method: method }); return { ok: true, sha: s(m?.sha, 40) }; });
}

// ── Administration ────────────────────────────────────────────────────────────────────────────
const REPO_SETTINGS = { description: 'description', homepage: 'homepage', private: 'private', hasIssues: 'has_issues', hasWiki: 'has_wiki', hasProjects: 'has_projects', allowMergeCommit: 'allow_merge_commit', allowSquashMerge: 'allow_squash_merge', allowRebaseMerge: 'allow_rebase_merge', deleteBranchOnMerge: 'delete_branch_on_merge', defaultBranch: 'default_branch' };

export async function createRepo(env, { name, organization, description, private: isPrivate = true, autoInit = true }) {
  assertAdminEnabled(env.instance);
  const only = String(env.instance.config.owner ?? '').trim();
  if (only && organization && organization.toLowerCase() !== only.toLowerCase()) throw new GhError('NOT_FOUND');
  const target = organization || only ? checkOwner(organization || only) : '';
  const json = { name: repoName(name), description: text(description, 350), private: isPrivate !== false, auto_init: autoInit !== false };
  return audited(env, 'repo.create', `${target || '~'}/${json.name}`, async () => {
    // Sans organisation, ou si le propriétaire est le compte du jeton : dépôt personnel.
    const personal = !target || (await env.api.get('user'))?.login?.toLowerCase() === target.toLowerCase();
    return { ok: true, repo: pickRepo(await env.api.write('POST', personal ? 'user/repos' : `orgs/${target}/repos`, json)) };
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
    else throw new GhError('invalid_input');
  }
  if (!Object.keys(json).length) throw new GhError('invalid_input');
  return audited(env, 'repo.update', `${r.full} ${Object.keys(json).join(',')}`, async () => ({ ok: true, repo: pickRepo(await env.api.write('PATCH', r.path, json)) }));
}
export async function setArchived(env, repo, archived) {
  const r = adminScope(env, repo);
  return audited(env, archived ? 'repo.archive' : 'repo.unarchive', r.full, async () => { await env.api.write('PATCH', r.path, { archived: archived === true }); stateOf(env.instance.id).listedAt = 0; return { ok: true }; });
}

async function currentProtection(api, path) {
  try { return await api.get(path); } catch (e) { if (e.code === 'NOT_FOUND') return null; throw e; }
}
const summary = (p) => (p ? {
  requiredReviews: p.required_pull_request_reviews ? Number(p.required_pull_request_reviews.required_approving_review_count) || 0 : null,
  requiredChecks: p.required_status_checks ? (p.required_status_checks.contexts ?? []).slice(0, 50).map((c) => s(c)) : null,
  enforceAdmins: p.enforce_admins?.enabled === true, allowForcePushes: p.allow_force_pushes?.enabled === true, allowDeletions: p.allow_deletions?.enabled === true,
} : null);
const logins = (o) => ({ users: (o?.users ?? []).map((u) => u.login), teams: (o?.teams ?? []).map((t) => t.slug), apps: (o?.apps ?? []).map((a) => a.slug) });

/** L'API remplace TOUTE la protection : les réglages non exposés ici sont relus et reconduits. */
export async function setProtection(env, repo, branchName, { requiredReviews, requiredChecks, enforceAdmins }) {
  const r = adminScope(env, repo);
  const path = `${r.path}/branches/${branchPath(branchName)}/protection`;
  if (requiredReviews !== undefined && requiredReviews !== null && !(Number.isInteger(requiredReviews) && requiredReviews >= 0 && requiredReviews <= 6)) throw new GhError('invalid_input');
  const checks = Array.isArray(requiredChecks) ? requiredChecks.slice(0, 50).map((c) => text(c, 200, { required: true })) : requiredChecks;
  return audited(env, 'protection.set', `${r.full}@${branchName}`, async () => {
    const cur = await currentProtection(env.api, path);
    const rv = cur?.required_pull_request_reviews;
    const reviews = requiredReviews === null ? null : (requiredReviews === undefined && !rv) ? null : {
      required_approving_review_count: requiredReviews ?? rv.required_approving_review_count ?? 0,
      dismiss_stale_reviews: rv?.dismiss_stale_reviews === true, require_code_owner_reviews: rv?.require_code_owner_reviews === true,
      require_last_push_approval: rv?.require_last_push_approval === true,
      ...(rv?.dismissal_restrictions ? { dismissal_restrictions: logins(rv.dismissal_restrictions) } : {}),
      ...(rv?.bypass_pull_request_allowances ? { bypass_pull_request_allowances: logins(rv.bypass_pull_request_allowances) } : {}),
    };
    const sc = cur?.required_status_checks;
    const status = checks === null ? null : checks === undefined ? (sc ? { strict: sc.strict === true, contexts: sc.contexts ?? [] } : null) : { strict: sc?.strict === true, contexts: checks };
    const on = (k) => cur?.[k]?.enabled === true;
    const saved = await env.api.write('PUT', path, {
      required_status_checks: status, required_pull_request_reviews: reviews,
      enforce_admins: enforceAdmins ?? on('enforce_admins'),
      restrictions: cur?.restrictions ? logins(cur.restrictions) : null,
      required_linear_history: on('required_linear_history'), allow_force_pushes: on('allow_force_pushes'), allow_deletions: on('allow_deletions'),
      block_creations: on('block_creations'), required_conversation_resolution: on('required_conversation_resolution'), lock_branch: on('lock_branch'), allow_fork_syncing: on('allow_fork_syncing'),
    });
    return { ok: true, protection: summary(saved) };
  });
}
export async function removeProtection(env, repo, branchName) {
  const r = adminScope(env, repo);
  const path = `${r.path}/branches/${branchPath(branchName)}/protection`;
  return audited(env, 'protection.remove', `${r.full}@${branchName}`, async () => { await env.api.write('DELETE', path); return { ok: true }; });
}

const PERMISSIONS = ['pull', 'triage', 'push', 'maintain', 'admin'];
export async function addCollaborator(env, repo, user, permission = 'push') {
  const r = adminScope(env, repo); const u = username(user);
  if (!PERMISSIONS.includes(permission)) throw new GhError('invalid_input');
  return audited(env, 'collaborator.add', `${r.full}:${u}=${permission}`, async () => { await env.api.write('PUT', `${r.path}/collaborators/${u}`, { permission }); return { ok: true }; });
}
export async function removeCollaborator(env, repo, user) {
  const r = adminScope(env, repo); const u = username(user);
  return audited(env, 'collaborator.remove', `${r.full}:${u}`, async () => { await env.api.write('DELETE', `${r.path}/collaborators/${u}`); return { ok: true }; });
}

/** Chiffrement « sealed box » exigé par GitHub : la valeur ne quitte le serveur que chiffrée pour le dépôt. */
export async function sealSecret(publicKeyBase64, value) {
  // Chargé à la demande, en CommonJS : la distribution ESM du paquet est incomplète.
  const sodium = createRequire(import.meta.url)('libsodium-wrappers');
  await sodium.ready;
  return sodium.to_base64(sodium.crypto_box_seal(sodium.from_string(value), sodium.from_base64(publicKeyBase64, sodium.base64_variants.ORIGINAL)), sodium.base64_variants.ORIGINAL);
}
export async function setSecret(env, repo, name, value) {
  const r = adminScope(env, repo); const n = secretName(name); const v = text(value, 48_000, { required: true });
  return audited(env, 'secret.set', `${r.full}:${n}`, async () => {
    const key = await env.api.get(`${r.path}/actions/secrets/public-key`);
    await env.api.write('PUT', `${r.path}/actions/secrets/${n}`, { encrypted_value: await sealSecret(key.key, v), key_id: key.key_id });
    return { ok: true, name: n };
  });
}
export async function deleteSecret(env, repo, name) {
  const r = adminScope(env, repo); const n = secretName(name);
  return audited(env, 'secret.delete', `${r.full}:${n}`, async () => { await env.api.write('DELETE', `${r.path}/actions/secrets/${n}`); return { ok: true }; });
}

export async function createWebhook(env, repo, { url, events, secret }) {
  const r = adminScope(env, repo); const target = webhookUrl(url);
  const list = events?.length ? events.slice(0, 30) : ['push'];
  if (!list.every((e) => typeof e === 'string' && /^(\*|[a-z_]{1,50})$/.test(e))) throw new GhError('invalid_input');
  const config = { url: target, content_type: 'json', insecure_ssl: '0', ...(secret ? { secret: text(secret, 200) } : {}) };
  // Seul l'hôte est journalisé : le chemin d'une URL de webhook contient souvent un jeton.
  return audited(env, 'webhook.create', `${r.full} ${new URL(target).host}`, async () => { const h = await env.api.write('POST', `${r.path}/hooks`, { name: 'web', active: true, events: list, config }); return { ok: true, id: h.id }; });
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
  const collaborators = await soft(async () => (await env.api.list(`${r.path}/collaborators`, { affiliation: 'direct' }, { max: 100 })).items.map((c) => ({ login: s(c.login, 39), role: s(c.role_name, 20) })));
  const secrets = await soft(async () => (await env.api.list(`${r.path}/actions/secrets`, {}, { max: 100, field: 'secrets' })).items.map((x) => ({ name: s(x.name, 100), updatedAt: s(x.updated_at, 30) })));
  // URL de webhook réduite à l'hôte et au début du chemin : requête et fragments peuvent porter des jetons.
  const webhooks = await soft(async () => (await env.api.list(`${r.path}/hooks`, {}, { max: 50 })).items.map((h) => ({ id: h.id, host: hostOf(h.config?.url), events: (h.events ?? []).slice(0, 30), active: h.active === true })));
  const protection = def ? await soft(async () => summary(await currentProtection(env.api, `${r.path}/branches/${branchPath(def)}/protection`))) : null;
  return {
    repo: pickRepo(info), branch: s(def),
    settings: Object.fromEntries(Object.entries(REPO_SETTINGS).map(([k, gh]) => [k, info[gh] ?? null])),
    protection, collaborators, secrets, webhooks, adminEnabled: env.instance.config.allowAdministration === true,
  };
}
function hostOf(url) { try { return new URL(url).host; } catch { return null; } }
