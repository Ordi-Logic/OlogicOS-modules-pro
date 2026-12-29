// ctx.instance est résolu et autorisé par le cœur (secrets déchiffrés, jamais renvoyés). Erreurs exposées : codes seulement.
import { createClient } from './client.js';
import * as R from './read.js';
import * as A from './actions.js';
import { collect } from './collect.js';
import { loadLatest, stateOf } from './state.js';
import { scopedRepo } from './validate.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };
const env = (ctx) => ({ ctx, instance: ctx.instance, user: ctx.principal?.id ? String(ctx.principal.id) : 'mcp', api: createClient(ctx.instance.config, ctx, { key: ctx.instance.id, signal: ctx.signal }) });

async function snapshot(ctx) {
  let s = await loadLatest(ctx, ctx.instance.id);
  if (!s) { await collect(ctx.instance, ctx, { signal: ctx.signal, force: true }); s = stateOf(ctx.instance.id).snapshot; }
  return s;
}
/** Éléments d'une section, tous dépôts ou un seul, avec le nom du dépôt. */
async function across(ctx, repo, limit, pick) {
  const s = await snapshot(ctx);
  const only = repo ? scopedRepo(ctx.instance.config, repo).full.toLowerCase() : null;
  const items = (s?.repos ?? []).filter((r) => !only || r.fullName.toLowerCase() === only).flatMap((r) => pick(r).map((x) => ({ repo: r.fullName, ...x })));
  return { instanceId: ctx.instance.id, collectedAt: s?.ts ?? null, total: items.length, items: items.slice(0, limit ?? 100) };
}

export const getStatus = (_a, ctx) => guard(async () => {
  const s = await snapshot(ctx);
  return { instanceId: ctx.instance.id, name: ctx.instance.name, status: s?.status ?? 'unknown', error: s?.error ?? null, counts: s?.counts ?? null, truncated: s?.truncated ?? false, missing: s?.missing ?? [], quota: s?.quota ?? null, token: s?.token ?? null, administrationEnabled: ctx.instance.config.allowAdministration === true };
});
export const listRepos = (a, ctx) => guard(async () => {
  const s = await snapshot(ctx);
  const q = a.search?.toLowerCase();
  const repos = (s?.repos ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q)).map(({ runs, pulls, issues, releases, alerts, ...r }) => ({ ...r, openPulls: pulls?.length ?? null, openIssues: issues?.length ?? null }));
  return { instanceId: ctx.instance.id, total: repos.length, repos: repos.slice(0, a.limit ?? 100) };
});
export const listWorkflowRuns = (a, ctx) => guard(async () => {
  if (a.repo) return { instanceId: ctx.instance.id, items: (await R.listRuns(env(ctx).api, scopedRepo(ctx.instance.config, a.repo).full, { branch: a.branch })).map((x) => ({ repo: a.repo, ...x })) };
  return across(ctx, null, a.limit, (r) => (r.runs ?? []).filter((x) => !a.failedOnly || x.conclusion === 'failure'));
});
export const listPullRequests = (a, ctx) => guard(() => across(ctx, a.repo, a.limit, (r) => r.pulls ?? []));
export const listIssues = (a, ctx) => guard(() => across(ctx, a.repo, a.limit, (r) => r.issues ?? []));
export const listReleases = (a, ctx) => guard(() => across(ctx, a.repo, a.limit, (r) => r.releases ?? []));
export const listSecurityAlerts = (a, ctx) => guard(() => across(ctx, a.repo, a.limit, (r) => R.ALERT_KINDS.flatMap((kind) => (r.alerts?.[kind] ?? []).map((x) => ({ kind, ...x })))));

export const rerunWorkflow = (a, ctx) => guard(() => A.rerunWorkflow(env(ctx), a.repo, a.runId, { failedOnly: a.failedOnly === true }));
export const cancelWorkflow = (a, ctx) => guard(() => A.cancelWorkflow(env(ctx), a.repo, a.runId));
export const createIssue = (a, ctx) => guard(() => A.createIssue(env(ctx), a.repo, a));
export const commentIssue = (a, ctx) => guard(() => A.commentIssue(env(ctx), a.repo, a.number, a.body));
export const closeIssue = (a, ctx) => guard(() => A.closeIssue(env(ctx), a.repo, a.number));
export const mergePullRequest = (a, ctx) => guard(() => A.mergePull(env(ctx), a.repo, a.number, { method: a.method }));

export const getRepoAdministration = (a, ctx) => guard(() => A.getAdministration(env(ctx), a.repo));
export const createRepo = (a, ctx) => guard(() => A.createRepo(env(ctx), a));
export const updateRepo = (a, ctx) => guard(() => { const { repo, ...settings } = a; return A.updateRepo(env(ctx), repo, settings); });
export const archiveRepo = (a, ctx) => guard(() => A.setArchived(env(ctx), a.repo, a.archived !== false));
export const setBranchProtection = (a, ctx) => guard(() => A.setProtection(env(ctx), a.repo, a.branch, a));
export const removeBranchProtection = (a, ctx) => guard(() => A.removeProtection(env(ctx), a.repo, a.branch));
export const addCollaborator = (a, ctx) => guard(() => A.addCollaborator(env(ctx), a.repo, a.user, a.permission));
export const removeCollaborator = (a, ctx) => guard(() => A.removeCollaborator(env(ctx), a.repo, a.user));
export const setActionsSecret = (a, ctx) => guard(() => A.setSecret(env(ctx), a.repo, a.name, a.value));
export const deleteActionsSecret = (a, ctx) => guard(() => A.deleteSecret(env(ctx), a.repo, a.name));
export const createWebhook = (a, ctx) => guard(() => A.createWebhook(env(ctx), a.repo, a));
export const deleteWebhook = (a, ctx) => guard(() => A.deleteWebhook(env(ctx), a.repo, a.hookId));
