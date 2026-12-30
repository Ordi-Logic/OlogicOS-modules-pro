// ctx.instance est résolu et autorisé par le cœur. Aucune valeur de `.env` n'est renvoyée ; les journaux sont des données NON FIABLES.
import * as A from './apps.js';
import { startOperation } from './ops.js';
import { listEnv, applyEntries } from './envfile.js';
import { PmError, envKey } from './validate.js';
import { prepareGithub, prepareRepository, prepareUpdate } from './sources.js';
import { publicSources } from './source-store.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };
const brief = (p) => ({ name: p.name, status: p.status, mode: p.mode, pid: p.pid, cpuPct: p.cpu, memoryMB: Math.round(p.memory / 1048576), restarts: p.restarts, uptimeSec: p.uptime ? Math.round((Date.now() - p.uptime) / 1000) : null, port: p.port, nodeVersion: p.nodeVersion });
const operation = async (ctx, kind, app, fn) => {
  const op = startOperation(ctx, ctx.instance, { kind, app, by: 'mcp' }, fn);
  const r = await op.done;
  return { instanceId: ctx.instance.id, ...r, untrusted: true, output: op.log.slice(-4000) };
};

export const getStatus = (_a, ctx) => guard(async () => {
  const o = await A.overview(ctx, ctx.instance);
  return { instanceId: ctx.instance.id, node: o.node, pm2: o.pm2, error: o.error, processes: o.processes.map(brief) };
});
export const listApps = (_a, ctx) => guard(async () => {
  const o = await A.overview(ctx, ctx.instance);
  const sources = await publicSources(ctx, ctx.instance);
  return { instanceId: ctx.instance.id, apps: o.apps.map((a) => ({ source: sources.get(a.name) ?? null, name: a.name, version: a.version, currentRelease: a.current, releases: a.releases, scripts: a.scripts.map((s) => s.name), launch: a.settings && { type: a.settings.type, entry: a.settings.entry, execMode: a.settings.execMode, instances: a.settings.instances } })) };
});
export const getLogs = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, name: args.name, untrusted: true, ...(await A.logs(ctx, ctx.instance, args.name, Math.min(Number(args.lines) || 100, 300))) }));
export const listEnvKeys = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, app: args.app, keys: listEnv(await A.readEnv(ctx, ctx.instance, args.app)).map((e) => e.key) }));

export const controlApp = (args, ctx) => guard(async () => {
  if (!['start', 'restart', 'reload', 'scale'].includes(args.action)) throw new PmError('invalid_action');
  await A.control(ctx, ctx.instance, args.name, args.action, { instances: args.instances });
  return { instanceId: ctx.instance.id, name: args.name, action: args.action, ok: true };
});
export const removeApp = (args, ctx) => guard(async () => {
  if (!['stop', 'delete'].includes(args.action)) throw new PmError('invalid_action');
  await A.control(ctx, ctx.instance, args.name, args.action);
  return { instanceId: ctx.instance.id, name: args.name, action: args.action, ok: true };
});
export const runScript = (args, ctx) => guard(() => operation(ctx, 'script', args.app, (io) => A.runScript(ctx, ctx.instance, args.app, args.script, io)));
export const rollback = (args, ctx) => guard(() => operation(ctx, 'rollback', args.app, (io) => A.rollback(ctx, ctx.instance, args.app, args.release, io)));
export const setEnv = (args, ctx) => guard(async () => {
  envKey(args.key);
  if (typeof args.value !== 'string') throw new PmError('invalid_env_value');
  const current = await A.readEnv(ctx, ctx.instance, args.app);
  const entries = listEnv(current).filter((e) => e.key !== args.key).concat({ key: args.key, value: args.value });
  await A.writeEnv(ctx, ctx.instance, args.app, applyEntries(current, entries));
  return { instanceId: ctx.instance.id, app: args.app, key: args.key, ok: true, restartRequired: true };
});
export const createApp = (args, ctx) => guard(() => operation(ctx, 'create', args.app, (io) => A.createApp(ctx, ctx.instance, args.app, args.template, io)));
export const installApp = (args, ctx) => guard(() => operation(ctx, 'install', args.app, (io) => A.installDeps(ctx, ctx.instance, args.app, io)));
export const mountApp = (args, ctx) => guard(async () => ({ instanceId: ctx.instance.id, ...(await A.mount(ctx, ctx.instance, args.app, args.enabled)) }));
/** Sans argument : instances de dépôts ; avec `source` : ses dépôts ; avec `repo` en plus : ses branches et releases. */
export const listRepositories = (args, ctx) => guard(async () => {
  if (!ctx.repositories) throw new PmError('no_repository_source');
  if (!args.source) return { sources: await ctx.repositories.sources(ctx.principal) };
  const r = args.repo ? await ctx.repositories.branches(args.source, args.repo, ctx.principal) : await ctx.repositories.repos(args.source, ctx.principal);
  // Les releases sont un complément : leur échec ne masque pas les branches.
  const published = args.repo ? await ctx.repositories.releases(args.source, args.repo, ctx.principal).catch(() => null) : null;
  return { source: args.source, untrusted: true, ...r, ...(published ?? {}) };
});
export const deployRepository = (args, ctx) => guard(async () => {
  const work = await prepareRepository(ctx, ctx.instance, args.app, { source: args.source, repo: args.repo, ref: args.ref }, ctx.principal);
  return operation(ctx, 'github', args.app, work);
});
// Jamais de jeton par l'IA : dépôt public, ou source déjà mémorisée depuis l'interface.
export const deployGithub = (args, ctx) => guard(async () => {
  const work = await prepareGithub(ctx, ctx.instance, args.app, { repo: args.repo, ref: args.ref });
  return operation(ctx, 'github', args.app, work);
});
export const updateGithub = (args, ctx) => guard(async () => {
  const update = await prepareUpdate(ctx, ctx.instance, args.app);
  if (update.upToDate) return { instanceId: ctx.instance.id, app: args.app, upToDate: true, sha: update.sha };
  return operation(ctx, 'github', args.app, update.run);
});
