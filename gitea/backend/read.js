// Lectures Gitea : sorties en listes blanches de champs (jamais la réponse brute).
import { GtError, branch as checkBranch, owner as checkOwner, parseRepo, repoFilter } from './validate.js';

export const MAX_REPOS = 300;
const MAX_ITEMS = 25;
const s = (v, n = 200) => (v === null || v === undefined ? null : String(v).slice(0, n));
// Un lien n'est repris que s'il vise l'adresse configurée (`ROOT_URL` du serveur identique).
const htmlUrl = (v, base) => (typeof v === 'string' && v.startsWith(base) ? v.slice(0, 500) : null);

export const pickRepo = (r, base) => ({
  fullName: s(r.full_name, 141), owner: s(r.owner?.login, 40), name: s(r.name, 100), private: r.private === true, archived: r.archived === true,
  fork: r.fork === true, defaultBranch: s(r.default_branch), description: s(r.description, 350), language: s(r.language, 50),
  stars: Number(r.stars_count) || 0, pushedAt: s(r.updated_at, 30), url: htmlUrl(r.html_url, base),
  canAdmin: r.permissions?.admin === true, canPush: r.permissions?.push === true,
});
// Gitea identifie le workflow par `path` (« ci.yml@refs/heads/main ») ; `display_title` est le titre du commit.
export const pickRun = (r, base) => {
  const workflow = s(String(r.path ?? '').split('@')[0]);
  return {
    id: r.id, workflowId: workflow, name: workflow || s(r.display_title), branch: s(r.head_branch), event: s(r.event, 40), status: s(r.status, 20),
    conclusion: s(r.conclusion, 20), createdAt: s(r.created_at ?? r.started_at, 30), url: htmlUrl(r.html_url, base),
  };
};
export const pickPull = (p, base) => ({
  number: p.number, title: s(p.title), author: s(p.user?.login, 60), draft: p.draft === true, head: s(p.head?.ref), base: s(p.base?.ref),
  reviewers: (p.requested_reviewers?.length ?? 0) + (p.requested_reviewers_teams?.length ?? 0), createdAt: s(p.created_at, 30), updatedAt: s(p.updated_at, 30), url: htmlUrl(p.html_url, base),
});
export const pickIssue = (i, base) => ({
  number: i.number, title: s(i.title), author: s(i.user?.login, 60), labels: (i.labels ?? []).slice(0, 10).map((l) => s(l?.name ?? l, 50)),
  createdAt: s(i.created_at, 30), updatedAt: s(i.updated_at, 30), url: htmlUrl(i.html_url, base),
});
export const pickRelease = (r, base) => ({ id: r.id, tag: s(r.tag_name, 100), name: s(r.name), prerelease: r.prerelease === true, publishedAt: s(r.published_at, 30), url: htmlUrl(r.html_url, base) });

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
        repos.push(pickRepo(await api.get(repoPath(full)), api.base));
      } catch (e) { if (!['NOT_FOUND', 'invalid_repo', 'invalid_owner'].includes(e.code)) throw e; missing.push(s(full, 141)); }
    }
    return { repos, truncated: filter.length > MAX_REPOS, missing };
  }
  const opts = { max: MAX_REPOS };
  const own = () => api.list('user/repos', {}, opts);
  let r;
  if (!only) r = await own();
  else if ((await api.get('user'))?.login?.toLowerCase() === only.toLowerCase()) {
    const all = await own();
    r = { ...all, items: all.items.filter((x) => x.owner?.login?.toLowerCase() === only.toLowerCase()) };
  } else {
    try { r = await api.list(`orgs/${only}/repos`, {}, opts); }
    catch (e) { if (e.code !== 'NOT_FOUND') throw e; r = await api.list(`users/${only}/repos`, {}, opts); }
  }
  const repos = r.items.map((x) => pickRepo(x, api.base)).sort((a, b) => String(b.pushedAt).localeCompare(String(a.pushedAt)));
  return { repos, truncated: r.truncated, missing: [] };
}

/** Runs les plus récents d'abord ; `latestOnly` = dernier run de chaque workflow. */
export async function listRuns(api, full, { branch, latestOnly = false } = {}) {
  if (!(await api.features()).runs) throw new GtError('UNSUPPORTED');
  const { items } = await api.list(`${repoPath(full)}/actions/runs`, { branch: branch ? checkBranch(branch) : undefined }, { max: 30, field: 'workflow_runs' });
  const runs = items.map((x) => pickRun(x, api.base)).sort((a, b) => b.id - a.id);
  if (!latestOnly) return runs;
  const seen = new Set();
  return runs.filter((r) => !seen.has(r.workflowId) && seen.add(r.workflowId));
}
export const listPulls = async (api, full) => (await api.list(`${repoPath(full)}/pulls`, { state: 'open' }, { max: MAX_ITEMS })).items.map((x) => pickPull(x, api.base));
export const listIssues = async (api, full) => (await api.list(`${repoPath(full)}/issues`, { state: 'open', type: 'issues' }, { max: MAX_ITEMS })).items.map((x) => pickIssue(x, api.base));
export const listReleases = async (api, full) => (await api.list(`${repoPath(full)}/releases`, {}, { max: 5 })).items.filter((r) => !r.draft).map((x) => pickRelease(x, api.base));
