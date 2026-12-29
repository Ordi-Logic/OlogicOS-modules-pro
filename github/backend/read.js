// Lectures GitHub : sorties en listes blanches de champs (jamais la réponse brute).
import { branch as checkBranch, owner as checkOwner, parseRepo, repoFilter } from './validate.js';

export const MAX_REPOS = 300;
const MAX_ITEMS = 25;
const s = (v, n = 200) => (v === null || v === undefined ? null : String(v).slice(0, n));
const htmlUrl = (v) => (typeof v === 'string' && v.startsWith('https://github.com/') ? v.slice(0, 500) : null);

export const pickRepo = (r) => ({
  fullName: s(r.full_name, 141), owner: s(r.owner?.login, 39), name: s(r.name, 100), private: r.private === true, archived: r.archived === true,
  fork: r.fork === true, defaultBranch: s(r.default_branch), description: s(r.description, 350), language: s(r.language, 50),
  stars: Number(r.stargazers_count) || 0, pushedAt: s(r.pushed_at, 30), url: htmlUrl(r.html_url),
  canAdmin: r.permissions?.admin === true, canPush: r.permissions?.push === true,
});
export const pickRun = (r) => ({
  id: r.id, workflowId: r.workflow_id, name: s(r.name), branch: s(r.head_branch), event: s(r.event, 40), status: s(r.status, 20),
  conclusion: s(r.conclusion, 20), createdAt: s(r.created_at, 30), url: htmlUrl(r.html_url),
});
export const pickPull = (p) => ({
  number: p.number, title: s(p.title), author: s(p.user?.login, 60), draft: p.draft === true, head: s(p.head?.ref), base: s(p.base?.ref),
  reviewers: (p.requested_reviewers?.length ?? 0) + (p.requested_teams?.length ?? 0), createdAt: s(p.created_at, 30), updatedAt: s(p.updated_at, 30), url: htmlUrl(p.html_url),
});
export const pickIssue = (i) => ({
  number: i.number, title: s(i.title), author: s(i.user?.login, 60), labels: (i.labels ?? []).slice(0, 10).map((l) => s(l?.name ?? l, 50)),
  createdAt: s(i.created_at, 30), updatedAt: s(i.updated_at, 30), url: htmlUrl(i.html_url),
});
export const pickRelease = (r) => ({ id: r.id, tag: s(r.tag_name, 100), name: s(r.name), prerelease: r.prerelease === true, publishedAt: s(r.published_at, 30), url: htmlUrl(r.html_url) });

// Alertes de sécurité : la valeur d'un secret détecté n'est jamais copiée (et `hide_secret=true` est demandé à l'API).
const ALERTS = {
  dependabot: { path: 'dependabot/alerts', query: {}, pick: (a) => ({ severity: s(a.security_advisory?.severity ?? a.security_vulnerability?.severity, 20), summary: s(a.security_advisory?.summary), subject: s(a.dependency?.package?.name, 150) }) },
  code: { path: 'code-scanning/alerts', query: {}, pick: (a) => ({ severity: s(a.rule?.security_severity_level ?? a.rule?.severity, 20), summary: s(a.rule?.description), subject: s(a.most_recent_instance?.location?.path, 250) }) },
  secret: { path: 'secret-scanning/alerts', query: { hide_secret: true }, pick: (a) => ({ severity: 'critical', summary: s(a.secret_type_display_name ?? a.secret_type, 150), subject: null }) },
};
export const ALERT_KINDS = Object.keys(ALERTS);

export const repoPath = (full) => { const r = parseRepo(full); return `repos/${r.owner}/${r.name}`; };

/** Dépôts visibles par l'instance, les plus récemment actifs d'abord : { repos, truncated, missing }. */
export async function listRepos(api, cfg) {
  const filter = repoFilter(cfg);
  const only = String(cfg.owner ?? '').trim();
  if (only) checkOwner(only);
  if (filter.length) {
    const repos = []; const missing = [];
    for (const full of filter.slice(0, MAX_REPOS)) {
      try {
        if (only && parseRepo(full).owner.toLowerCase() !== only.toLowerCase()) { missing.push(s(full, 141)); continue; }
        repos.push(pickRepo(await api.get(repoPath(full))));
      } catch (e) { if (!['NOT_FOUND', 'invalid_repo', 'invalid_owner'].includes(e.code)) throw e; missing.push(s(full, 141)); }
    }
    return { repos, truncated: filter.length > MAX_REPOS, missing };
  }
  const opts = { max: MAX_REPOS };
  let r;
  if (!only) r = await api.list('user/repos', { affiliation: 'owner,collaborator,organization_member', sort: 'pushed' }, opts);
  else if ((await api.get('user'))?.login?.toLowerCase() === only.toLowerCase()) r = await api.list('user/repos', { affiliation: 'owner', sort: 'pushed' }, opts);
  else {
    try { r = await api.list(`orgs/${only}/repos`, { sort: 'pushed' }, opts); }
    catch (e) { if (e.code !== 'NOT_FOUND') throw e; r = await api.list(`users/${only}/repos`, { sort: 'pushed' }, opts); }
  }
  return { repos: r.items.map(pickRepo), truncated: r.truncated, missing: [] };
}

/** Dernier run de chaque workflow sur la branche demandée (par défaut : toutes). */
export async function listRuns(api, full, { branch, latestOnly = false } = {}) {
  const { items } = await api.list(`${repoPath(full)}/actions/runs`, { branch: branch ? checkBranch(branch) : undefined }, { max: 30, field: 'workflow_runs' });
  const runs = items.map(pickRun);
  if (!latestOnly) return runs;
  const seen = new Set();
  return runs.filter((r) => !seen.has(r.workflowId) && seen.add(r.workflowId));
}
export const listPulls = async (api, full) => (await api.list(`${repoPath(full)}/pulls`, { state: 'open' }, { max: MAX_ITEMS })).items.map(pickPull);
// L'API des issues renvoie aussi les PR : elles sont écartées.
export const listIssues = async (api, full) => (await api.list(`${repoPath(full)}/issues`, { state: 'open' }, { max: 100 })).items.filter((i) => !i.pull_request).slice(0, MAX_ITEMS).map(pickIssue);
export const listReleases = async (api, full) => (await api.list(`${repoPath(full)}/releases`, {}, { max: 5 })).items.filter((r) => !r.draft).map(pickRelease);

/** Alertes ouvertes par famille ; `null` = fonction désactivée ou non autorisée pour ce dépôt (ce n'est pas une panne). */
export async function listAlerts(api, full) {
  const out = {};
  for (const [kind, def] of Object.entries(ALERTS)) {
    try {
      const { items } = await api.list(`${repoPath(full)}/${def.path}`, { state: 'open', ...def.query }, { max: MAX_ITEMS });
      out[kind] = items.map((a) => ({ number: a.number, createdAt: s(a.created_at, 30), url: htmlUrl(a.html_url), ...def.pick(a) }));
    } catch (e) {
      if (!['NOT_FOUND', 'FORBIDDEN', 'invalid_request', 'http_410', 'http_451'].includes(e.code)) throw e;
      out[kind] = null;
    }
  }
  return out;
}
