import { createClient, baseUrlOf, GtError } from './client.js';
import * as R from './read.js';
import * as A from './actions.js';
import { collect } from './collect.js';
import { stateOf, loadLatest, loadActions } from './state.js';
import { scopedRepo } from './validate.js';

const MASK = '********';
const str = (max = 255) => ({ type: 'string', maxLength: max });
const int = { type: 'integer', minimum: 1 };
const bool = { type: 'boolean' };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const params = (extra = {}) => ({ type: 'object', required: ['id', ...Object.keys(extra)], properties: { id: str(64), ...extra } });
const REPO = { owner: str(40), repo: str(100) };

const HTTP = { AUTH: 502, FORBIDDEN: 403, UNSUPPORTED: 409, invalid_target: 400, ADMIN_DISABLED: 403, NOT_FOUND: 404, conflict: 409, not_mergeable: 409, RATE_LIMIT: 429 };
// Erreur HTTP : code seulement, jamais le message distant ni de secret. (AUTH = jeton Gitea refusé, pas la session.)
const toHttp = (e) => Object.assign(new Error(e.code), { statusCode: HTTP[e.code] ?? (e.code.startsWith('invalid_') ? 400 : 502) });

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const adm = { preHandler: router.requireRole('admin') };
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  const full = (req) => `${req.params.owner}/${req.params.repo}`;
  // getInstance d'abord : 404 si l'instance n'appartient pas au module.
  const run = (fn) => async (req) => {
    const instance = await getInstance(req.params.id);
    if (!instance.enabled) throw Object.assign(new Error('Instance désactivée'), { statusCode: 409 });
    try { return await fn({ ctx, instance, user: userOf(req), api: createClient(instance.config, ctx, { key: instance.id }) }, req); }
    catch (e) { if (e instanceof GtError) throw toHttp(e); throw e; }
  };

  router.get('/instances/:id/latest', { schema: { params: params() } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { instanceId: inst.id, snapshot: await loadLatest(ctx, inst.id) };
  });
  router.post('/instances/:id/refresh', { schema: { params: params() }, ...act }, async (req) => {
    const inst = await getInstance(req.params.id);
    if (!inst.enabled) throw Object.assign(new Error('Instance désactivée'), { statusCode: 409 });
    const r = await collect(inst, ctx, { force: true });
    return { status: r.status, snapshot: stateOf(inst.id).snapshot };
  });
  router.get('/instances/:id/actions', { schema: { params: params() } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { actions: await loadActions(ctx, inst.id, 50) };
  });

  const base = '/instances/:id/repos/:owner/:repo';
  router.get(`${base}/runs`, { schema: { params: params(REPO) } }, run(async (env, req) => ({ runs: await R.listRuns(env.api, scopedRepo(env.instance.config, full(req)).full) })));

  // ── Actions courantes ───────────────────────────────────────────────────────────────────────
  router.post(`${base}/runs/:runId/rerun`, { schema: { params: params({ ...REPO, runId: int }), body: obj({ failedOnly: bool }) }, ...act },
    run((env, req) => A.rerunWorkflow(env, full(req), req.params.runId, req.body ?? {})));
  router.post(`${base}/runs/:runId/cancel`, { schema: { params: params({ ...REPO, runId: int }), body: obj({}) }, ...act },
    run((env, req) => A.cancelWorkflow(env, full(req), req.params.runId)));
  router.post(`${base}/issues`, { schema: { params: params(REPO), body: obj({ title: str(256), body: str(60_000), labels: { type: 'array', maxItems: 10, items: str(50) } }, ['title']) }, ...act },
    run((env, req) => A.createIssue(env, full(req), req.body)));
  router.post(`${base}/issues/:number/comments`, { schema: { params: params({ ...REPO, number: int }), body: obj({ body: str(60_000) }, ['body']) }, ...act },
    run((env, req) => A.commentIssue(env, full(req), req.params.number, req.body.body)));
  router.post(`${base}/issues/:number/close`, { schema: { params: params({ ...REPO, number: int }), body: obj({}) }, ...act },
    run((env, req) => A.closeIssue(env, full(req), req.params.number)));
  router.post(`${base}/pulls/:number/merge`, { schema: { params: params({ ...REPO, number: int }), body: obj({ method: { enum: ['merge', 'squash', 'rebase'] } }) }, ...act },
    run((env, req) => A.mergePull(env, full(req), req.params.number, req.body ?? {})));

  // ── Administration (rôle admin + option de l'instance) ──────────────────────────────────────
  router.post('/instances/:id/repos', { schema: { params: params(), body: obj({ name: str(100), organization: str(40), description: str(350), private: bool, autoInit: bool }, ['name']) }, ...adm },
    run((env, req) => A.createRepo(env, req.body)));
  router.get(`${base}/administration`, { schema: { params: params(REPO) }, ...adm }, run((env, req) => A.getAdministration(env, full(req))));
  router.patch(`${base}/settings`, { schema: { params: params(REPO), body: obj({ description: str(350), homepage: str(350), private: bool, hasIssues: bool, hasWiki: bool, hasProjects: bool, allowMergeCommit: bool, allowSquashMerge: bool, allowRebaseMerge: bool, deleteBranchOnMerge: bool, defaultBranch: str(200) }) }, ...adm },
    run((env, req) => A.updateRepo(env, full(req), req.body)));
  router.post(`${base}/archive`, { schema: { params: params(REPO), body: obj({ archived: bool }, ['archived']) }, ...adm }, run((env, req) => A.setArchived(env, full(req), req.body.archived)));
  router.put(`${base}/protection`, { schema: { params: params(REPO), body: obj({ branch: str(200), requiredReviews: { type: ['integer', 'null'], minimum: 0, maximum: 6 }, requiredChecks: { type: ['array', 'null'], maxItems: 50, items: str(200) }, enforceAdmins: bool }, ['branch']) }, ...adm },
    run((env, req) => A.setProtection(env, full(req), req.body.branch, req.body)));
  router.post(`${base}/protection/remove`, { schema: { params: params(REPO), body: obj({ branch: str(200) }, ['branch']) }, ...adm }, run((env, req) => A.removeProtection(env, full(req), req.body.branch)));
  router.put(`${base}/collaborators/:user`, { schema: { params: params({ ...REPO, user: str(40) }), body: obj({ permission: { enum: ['read', 'write', 'admin'] } }) }, ...adm },
    run((env, req) => A.addCollaborator(env, full(req), req.params.user, req.body?.permission)));
  router.delete(`${base}/collaborators/:user`, { schema: { params: params({ ...REPO, user: str(40) }) }, ...adm }, run((env, req) => A.removeCollaborator(env, full(req), req.params.user)));
  router.put(`${base}/secrets/:name`, { schema: { params: params({ ...REPO, name: str(100) }), body: obj({ value: str(48_000) }, ['value']) }, ...adm },
    run((env, req) => A.setSecret(env, full(req), req.params.name, req.body.value)));
  router.delete(`${base}/secrets/:name`, { schema: { params: params({ ...REPO, name: str(100) }) }, ...adm }, run((env, req) => A.deleteSecret(env, full(req), req.params.name)));
  router.post(`${base}/webhooks`, { schema: { params: params(REPO), body: obj({ url: str(2048), events: { type: 'array', maxItems: 30, items: str(50) }, secret: str(200) }, ['url']) }, ...adm },
    run((env, req) => A.createWebhook(env, full(req), req.body)));
  router.delete(`${base}/webhooks/:hookId`, { schema: { params: params({ ...REPO, hookId: int }) }, ...adm }, run((env, req) => A.deleteWebhook(env, full(req), req.params.hookId)));

  // ── Test de connexion (formulaire non enregistré) ───────────────────────────────────────────
  // admin uniquement. Le jeton stocké n'est réutilisé que s'il est omis ou masqué ET que l'adresse est inchangée.
  router.post('/test-connection', { ...adm, schema: { body: obj({ instanceId: str(64), baseUrl: str(2048), token: str(255), owner: str(40), repos: str(8000), ignoreSslErrors: bool }, ['baseUrl']) } }, async (req) => {
    const cfg = { baseUrl: req.body.baseUrl, token: req.body.token, owner: req.body.owner ?? '', repos: req.body.repos ?? '', ignoreSslErrors: req.body.ignoreSslErrors === true };
    try {
      if (!cfg.token || cfg.token === MASK) {
        if (!req.body.instanceId) return { ok: false, error: 'AUTH' };
        const stored = (await getInstance(req.body.instanceId)).config;
        if (baseUrlOf(stored) !== baseUrlOf(cfg)) return { ok: false, error: 'token_required' };
        cfg.token = stored.token;
      }
      const api = createClient(cfg, ctx, { key: `test:${req.body.instanceId ?? 'new'}`, timeoutMs: 10_000 });
      const version = await api.version();
      const me = await api.get('user');
      const { repos, truncated, missing } = await R.listRepos(api, cfg);
      return { ok: true, version, login: String(me?.login ?? '').slice(0, 40), repoCount: repos.length, truncated, missing: missing.slice(0, 10), owners: [...new Set(repos.map((r) => r.owner))].slice(0, 20) };
    } catch (e) { return { ok: false, error: e instanceof GtError ? e.code : 'error' }; }
  });
}
