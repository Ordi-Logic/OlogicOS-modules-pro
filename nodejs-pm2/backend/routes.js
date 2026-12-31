// Routes /api/modules/nodejs-pm2 : lecture pour tous, mutations admin/operator (le cœur refuse déjà les écritures `viewer`).
import { PmError, MASK, MAX_ZIP_BYTES, normConfig, appName } from './validate.js';
import { exposures, mountedProjects } from './expose.js';
import { TEMPLATE_IDS } from './templates.js';
import * as A from './apps.js';
import { detect } from './provision.js';
import { ensureHost, startInstall } from './setup.js';
import { startOperation, getOperation, listOperations } from './ops.js';
import { listEnv, maskText, unmaskText, applyEntries, envObject } from './envfile.js';
import { inspectZip } from './zip.js';
import { prepareGithub, prepareRepository, prepareUpdate } from './sources.js';
import { forgetSource, publicSources } from './source-store.js';
import { stateOf } from './status.js';

const str = (max = 255) => ({ type: 'string', maxLength: max });
const body = (required, properties) => ({ schema: { body: { type: 'object', additionalProperties: false, required, properties } } });

const NOT_FOUND = ['NOT_FOUND', 'HOST_NOT_FOUND', 'repo_not_found'];
const CONFLICT = ['port_in_use', 'operation_in_progress', 'not_deployed', 'external_process', 'CONTAINER_MISSING', 'app_exists', 'no_github_source', 'no_repository_source', 'release_in_service'];
const BAD = ['invalid_input', 'invalid_target', 'invalid_auth', 'invalid_container', 'invalid_port', 'invalid_base_dir', 'invalid_app', 'invalid_process', 'invalid_script', 'invalid_release',
  'invalid_env_key', 'invalid_env_value', 'duplicate_env_key', 'masked_value_unknown', 'invalid_path', 'invalid_entry', 'invalid_persistent', 'invalid_settings', 'invalid_action',
  'secret_in_env', 'cluster_needs_script', 'invalid_template', 'mount_unsupported', 'invalid_zip', 'unsafe_zip', 'zip_too_big', 'no_package_json', 'confirmation_required', 'INVALID_TARGET',
  'invalid_repo', 'invalid_ref', 'invalid_token', 'not_node_project', 'no_release'];
/** Un code, jamais la sortie distante ni un secret. */
export function toHttp(e) {
  if (!e?.code || typeof e.code !== 'string') throw e;
  // Erreurs du pont des sources de dépôts : statut déjà fixé par le cœur.
  if (e.code.startsWith('repo_') && e.statusCode) return Object.assign(new Error(e.code), { statusCode: e.statusCode });
  const statusCode = NOT_FOUND.includes(e.code) ? 404 : CONFLICT.includes(e.code) ? 409 : BAD.includes(e.code) ? 400 : 502;
  return Object.assign(new Error(e.code), { statusCode });
}

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  const wrap = async (fn) => { try { return await fn(); } catch (e) { throw toHttp(e); } };
  const inst = (req) => getInstance(req.params.instanceId); // 404 si l'instance n'appartient pas au module
  const uploading = new Set();

  // Archive transmise en flux puis tamponnée avec un plafond (l'entrée standard SSH exige le contenu complet).
  router.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));
  const readBody = async (req) => {
    if (typeof req.body?.pipe !== 'function') throw new PmError('invalid_zip');
    if (Number(req.headers['content-length']) > MAX_ZIP_BYTES) throw new PmError('zip_too_big');
    const chunks = []; let size = 0;
    for await (const c of req.body) {
      size += c.length;
      if (size > MAX_ZIP_BYTES) throw new PmError('zip_too_big');
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  };

  router.get('/:instanceId/overview', async (req) => wrap(async () => {
    const instance = await inst(req);
    const o = await A.overview(ctx, instance);
    const state = stateOf(instance.id);
    state.snapshot = o;
    const mounted = new Set((await mountedProjects(ctx, instance.id).catch(() => [])).map((p) => p.app));
    const sources = await publicSources(ctx, instance);
    return { ...o, apps: o.apps.map((a) => ({ ...a, mounted: mounted.has(a.name), source: sources.get(a.name) ?? null })), mountSupported: !!ctx.storageMounts, runtime: normConfig(instance.config).runtime, history: state.history };
  }));
  // Identifiants d'exposition des projets (l'activation passe par l'API du cœur `/api/exposure`).
  router.get('/:instanceId/exposures', async (req) => wrap(async () => ({ projects: (await exposures(ctx, await inst(req))).map(({ id, app, port }) => ({ id, app, port })) })));

  router.get('/:instanceId/host', act, async (req) => wrap(async () => detect(ctx, await inst(req))));
  router.post('/:instanceId/host/install', act, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const op = await startInstall(ctx, instance, userOf(req));
    return reply.code(202).send({ operationId: op.id });
  }));
  // Préparation automatique : appelée à l'ouverture de l'instance (et par le job).
  router.post('/:instanceId/host/ensure', { ...act, ...body([], { retry: { type: 'boolean' } }) }, async (req) => wrap(async () => {
    const instance = await inst(req);
    return ensureHost(ctx, instance, { by: userOf(req), retry: req.body?.retry === true });
  }));

  router.get('/:instanceId/operations', act, async (req) => wrap(async () => ({ operations: listOperations((await inst(req)).id) })));
  router.get('/:instanceId/operations/:opId', act, async (req) => wrap(async () => {
    const op = getOperation((await inst(req)).id, req.params.opId);
    if (!op) throw new PmError('NOT_FOUND');
    return op;
  }));

  // Nouveau projet sans archive, à partir d'un modèle.
  router.post('/:instanceId/apps', { ...act, ...body(['app', 'template'], { app: str(40), template: { enum: TEMPLATE_IDS } }) }, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.body.app);
    await A.assertNewApp(ctx, instance, app);
    const op = startOperation(ctx, instance, { kind: 'create', app, by: userOf(req) }, (io) => A.createApp(ctx, instance, app, req.body.template, io));
    return reply.code(202).send({ operationId: op.id });
  }));
  router.post('/:instanceId/apps/:app/install', act, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    const op = startOperation(ctx, instance, { kind: 'install', app, by: userOf(req) }, (io) => A.installDeps(ctx, instance, app, io));
    return reply.code(202).send({ operationId: op.id });
  }));
  router.put('/:instanceId/apps/:app/mount', { ...act, ...body(['enabled'], { enabled: { type: 'boolean' } }) },
    async (req) => wrap(async () => A.mount(ctx, await inst(req), req.params.app, req.body.enabled)));

  router.post('/:instanceId/apps/:app/deploy', act, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    if (uploading.has(instance.id)) throw new PmError('operation_in_progress');
    uploading.add(instance.id);
    let op;
    try {
      const zip = await readBody(req);
      inspectZip(zip); // refus immédiat (400) avant de créer l'opération
      op = startOperation(ctx, instance, { kind: 'deploy', app, by: userOf(req) }, async (io) => {
        const done = await A.deploy(ctx, instance, app, zip, io);
        await forgetSource(ctx, instance, app); // le ZIP remplace la source GitHub
        return done;
      });
    } catch (e) { req.body?.resume?.(); throw e; } finally { uploading.delete(instance.id); }
    return reply.code(202).send({ operationId: op.id });
  }));

  // Projet chargé depuis GitHub : nouveau projet, ou nouvelle source d'un projet existant.
  router.post('/:instanceId/apps/:app/github', { ...act, ...body(['repo'], { repo: str(300), ref: str(200), token: str(255) }) }, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    const work = await prepareGithub(ctx, instance, app, req.body);
    const op = startOperation(ctx, instance, { kind: 'github', app, by: userOf(req) }, work);
    return reply.code(202).send({ operationId: op.id });
  }));
  // Projet chargé depuis le dépôt d'une instance github / gitea.
  router.post('/:instanceId/apps/:app/repository', { ...act, ...body(['source', 'repo'], { source: str(100), repo: str(141), ref: str(200) }) }, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    const work = await prepareRepository(ctx, instance, app, req.body, req.currentUser);
    const op = startOperation(ctx, instance, { kind: 'github', app, by: userOf(req) }, work);
    return reply.code(202).send({ operationId: op.id });
  }));
  // Redéploiement de la source mémorisée (URL GitHub ou dépôt d'un module).
  router.post('/:instanceId/apps/:app/github/update', { ...act, ...body([], { token: str(255) }) }, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    const update = await prepareUpdate(ctx, instance, app, req.body ?? {});
    if (update.upToDate) return { upToDate: true, sha: update.sha };
    const op = startOperation(ctx, instance, { kind: 'github', app, by: userOf(req) }, update.run);
    return reply.code(202).send({ operationId: op.id });
  }));

  router.post('/:instanceId/apps/:app/rollback', { ...act, ...body(['release'], { release: str(40) }) }, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    const op = startOperation(ctx, instance, { kind: 'rollback', app, by: userOf(req) }, (io) => A.rollback(ctx, instance, app, req.body.release, io));
    return reply.code(202).send({ operationId: op.id });
  }));

  router.delete('/:instanceId/apps/:app/releases/:release', act, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    // Opération verrouillée : pas de suppression pendant un déploiement ou un retour arrière.
    const op = startOperation(ctx, instance, { kind: 'delete-release', app, by: userOf(req) }, (io) => A.removeRelease(ctx, instance, app, req.params.release, io));
    return reply.code(202).send({ operationId: op.id });
  }));

  router.post('/:instanceId/apps/:app/script', { ...act, ...body(['script'], { script: str(80) }) }, async (req, reply) => wrap(async () => {
    const instance = await inst(req);
    const app = appName(req.params.app);
    const op = startOperation(ctx, instance, { kind: 'script', app, by: userOf(req) }, (io) => A.runScript(ctx, instance, app, req.body.script, io));
    return reply.code(202).send({ operationId: op.id });
  }));

  router.post('/:instanceId/processes/control', { ...act, ...body(['name', 'action'], { name: str(80), action: { enum: A.ACTIONS }, instances: {}, confirm: str(80) }) }, async (req) => wrap(async () => {
    const { name, action, instances, confirm } = req.body;
    if (action === 'delete' && confirm !== name) throw new PmError('confirmation_required');
    return A.control(ctx, await inst(req), name, action, { instances });
  }));

  router.put('/:instanceId/apps/:app/settings', { ...act, schema: { body: { type: 'object' } } }, async (req) => wrap(async () => ({ settings: await A.updateSettings(ctx, await inst(req), req.params.app, req.body) })));

  router.get('/:instanceId/logs', { ...act, schema: { querystring: { type: 'object', required: ['name'], properties: { name: str(80), lines: { type: 'integer', minimum: 1, maximum: 1000 } } } } },
    async (req) => wrap(async () => A.logs(ctx, await inst(req), req.query.name, req.query.lines)));

  // .env : valeurs masquées par défaut ; `viewer` voit les clés, la révélation est auditée.
  router.get('/:instanceId/apps/:app/env', async (req) => wrap(async () => {
    const text = await A.readEnv(ctx, await inst(req), req.params.app);
    return { entries: listEnv(text).map((e) => ({ key: e.key, value: e.value === '' ? '' : MASK })), ...(req.currentUser?.role === 'viewer' ? {} : { raw: maskText(text) }) };
  }));
  router.post('/:instanceId/apps/:app/env/reveal', { ...act, ...body([], { key: str(128) }) }, async (req) => wrap(async () => {
    const instance = await inst(req);
    const { key } = req.body ?? {};
    if (!key && req.currentUser?.role !== 'admin') throw Object.assign(new Error('FORBIDDEN'), { statusCode: 403 });
    const text = await A.readEnv(ctx, instance, req.params.app);
    ctx.events.emit('nodejs-pm2.action', { app: req.params.app, action: key ? `env-reveal:${String(key).slice(0, 128)}` : 'env-reveal-all', by: userOf(req) }, { instanceId: instance.id, severity: 'info', persist: true });
    if (!key) return { raw: text };
    const all = envObject(text);
    if (!Object.hasOwn(all, key)) throw new PmError('NOT_FOUND');
    return { value: all[key] };
  }));
  router.put('/:instanceId/apps/:app/env', {
    ...act, bodyLimit: 600 * 1024,
    ...body([], { raw: str(262144), entries: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: false, required: ['key', 'value'], properties: { key: str(128), value: str(32768) } } } }),
  }, async (req) => wrap(async () => {
    const instance = await inst(req);
    const { raw, entries } = req.body;
    if ((raw === undefined) === (entries === undefined)) throw new PmError('invalid_input');
    const current = await A.readEnv(ctx, instance, req.params.app);
    await A.writeEnv(ctx, instance, req.params.app, raw === undefined ? applyEntries(current, entries) : unmaskText(raw, current));
    return { ok: true };
  }));
}
