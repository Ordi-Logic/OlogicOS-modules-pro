// Actions sur les applications (déploiement, retour arrière, PM2, .env, scripts) : toutes passent par `run`.
import { randomBytes } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import { PmError, FIRST_PORT, hostPortOf, normConfig, appName, procName, scriptName, releaseId } from './validate.js';
import { run, runNode, q } from './runner.js';
import { inspectZip } from './zip.js';
import { templateFiles } from './templates.js';
import { normSettings, detectSettings, buildEcosystem, signature } from './ecosystem.js';
import { MAX_ENV_BYTES, redactWith, envObject } from './envfile.js';
import { syncProjects, removeProject, setMounted } from './expose.js';
import { forgetSource } from './source-store.js';
import { OVERVIEW, LOGS } from './remote.js';

export const KEEP_RELEASES = 5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dirOf = (instance, app) => `${normConfig(instance.config).baseDir}/${appName(app)}`;

export async function overview(ctx, instance) {
  const cfg = normConfig(instance.config);
  const o = await runNode(ctx, instance, OVERVIEW, [cfg.baseDir], { timeoutMs: 45_000 });
  await syncProjects(ctx, instance, o.apps);
  // `reachable: false` = port non publié par le conteneur.
  return { ...o, apps: o.apps.map((a) => ({ ...a, reachable: !a.settings?.port || hostPortOf(cfg, a.settings.port) !== null })) };
}

/** Deux projets d'une même machine ne peuvent pas écouter sur le même port. */
function assertPortFree(apps, app, port) {
  if (port && apps.some((a) => a.name !== app && a.settings?.port === port)) throw new PmError('port_in_use');
}

/** Premier déploiement : le `PORT` du `.env` fait foi, sinon le premier port libre à partir de 3000. */
function choosePort(apps, app, envText) {
  const wanted = Number(envObject(envText).PORT);
  if (Number.isInteger(wanted) && wanted > 0 && wanted <= 65535) { assertPortFree(apps, app, wanted); return wanted; }
  const used = new Set(apps.map((a) => a.settings?.port));
  let port = FIRST_PORT;
  while (used.has(port)) port += 1;
  return port;
}

export async function getApp(ctx, instance, app) {
  appName(app);
  const o = await overview(ctx, instance);
  const found = o.apps.find((a) => a.name === app);
  if (!found) throw new PmError('NOT_FOUND');
  return { ...found, processes: o.processes.filter((p) => p.name === app) };
}

/** Écrit un fichier de façon atomique ; le contenu passe par l'entrée standard, jamais par la ligne de commande. */
const writeFile = (ctx, instance, path, content, mode = '644') => run(ctx, instance,
  `umask 077 && cat > ${q(`${path}.tmp`)} && chmod ${mode} ${q(`${path}.tmp`)} && mv -f ${q(`${path}.tmp`)} ${q(path)}`, { stdin: content });
const readFile = async (ctx, instance, path) => (await run(ctx, instance, `cat ${q(path)} 2>/dev/null || true`)).stdout;

const saveSettings = (ctx, instance, app, settings) => writeFile(ctx, instance, `${dirOf(instance, app)}/app.json`, `${JSON.stringify({ name: app, settings }, null, 2)}\n`);

/** Lance ou recharge l'application d'après ses réglages, puis `pm2 save`. */
async function applyPm2(ctx, instance, app, settings, { write, restart = false } = {}) {
  const dir = dirOf(instance, app);
  await writeFile(ctx, instance, `${dir}/ecosystem.config.cjs`, buildEcosystem(app, settings, dir));
  const sig = Buffer.from(signature(settings)).toString('base64');
  await run(ctx, instance, `cd ${q(dir)}
if [ -f .applied ] && [ "$(cat .applied)" = ${q(sig)} ] && pm2 id ${q(app)} | grep -q '[0-9]'; then
  pm2 ${restart ? 'restart' : 'startOrReload'} ecosystem.config.cjs --update-env
else
  pm2 delete ${q(app)} >/dev/null 2>&1 || true
  pm2 start ecosystem.config.cjs
fi
printf %s ${q(sig)} > .applied
pm2 save --force >/dev/null`, { timeoutMs: 120_000, onData: write, failCode: 'PM2_FAILED' });
}

/** Tous les processus en ligne et aucun redémarrage pendant la fenêtre d'observation. */
async function checkHealth(ctx, instance, app, settings) {
  const half = (settings.healthDelaySec * 1000) / 2;
  const sample = async () => (await overview(ctx, instance)).processes.filter((p) => p.name === app);
  await sleep(half);
  const a = await sample();
  await sleep(half);
  const b = await sample();
  const restarts = (l) => l.reduce((n, p) => n + p.restarts, 0);
  if (!b.length || b.some((p) => p.status !== 'online') || restarts(b) > restarts(a)) throw new PmError('UNHEALTHY');
}

const emit = (ctx, instance, type, payload, severity = 'info') => {
  try { ctx.events.emit(`nodejs-pm2.${type}`, payload, { instanceId: instance.id, severity, persist: true }); } catch { /* bus indisponible */ }
};

const switchCurrent = (ctx, instance, dir, id) => run(ctx, instance, `cd ${q(dir)} && ln -sfn ${q(`releases/${id}`)} current.tmp && mv -T current.tmp current`);
const currentOf = async (ctx, instance, dir) => (await run(ctx, instance, `readlink ${q(`${dir}/current`)} || true`)).stdout.trim().split('/').pop() || null;

/**
 * À exécuter dans la nouvelle version : reprend les `.env` de la version en service.
 * Un `.env` recréé en vrai fichier (lien remplacé) et plus récent devient le fichier partagé ;
 * les variantes (`.env.local`, `.env.production`…) absentes de la nouvelle version sont recopiées.
 */
export const keepEnvScript = (previous) => (previous ? `p=${q(`../${previous}`)}
if [ -f "$p/.env" ] && [ ! -L "$p/.env" ] && [ -s "$p/.env" ] && [ "$p/.env" -nt ../../shared/.env ]; then cp "$p/.env" ../../shared/.env; fi
for f in "$p"/.env.*; do if [ -f "$f" ] && [ ! -e "\${f##*/}" ]; then cp -p "$f" "\${f##*/}"; fi; done` : '');

/** Déploie une archive (Buffer) ou les fichiers d'un modèle (`{ files }`) ; en cas d'échec, l'application reste (ou revient) sur la version précédente.
 * Une application neuve qui ne démarre pas est conservée telle quelle (`started: false`) : elle peut attendre sa configuration. */
export async function deploy(ctx, instance, app, source, { step, write }, { defaults } = {}) {
  const meta = Buffer.isBuffer(source) ? inspectZip(source) : null;
  const dir = dirOf(instance, app);
  const id = `${new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}-${randomBytes(2).toString('hex')}`;
  const rel = `${dir}/releases/${id}`;
  const previous = await currentOf(ctx, instance, dir);
  let switched = false;
  let settings;
  try {
    if (meta) {
      step('upload');
      await run(ctx, instance, `mkdir -p ${q(`${dir}/releases`)} ${q(`${dir}/shared`)} && cat > ${q(`${dir}/.upload.zip`)}`, { stdin: source, timeoutMs: 10 * 60_000, failCode: 'UPLOAD_FAILED' });
      step('extract');
      // Les liens symboliques sont retirés après extraction, avant que npm ne crée les siens.
      await run(ctx, instance, `set -e
cd ${q(dir)}
rm -rf .unpack && mkdir .unpack
unzip -q .upload.zip -d .unpack
find .unpack -type l -delete
mv .unpack/${meta.root ? q(meta.root.slice(0, -1)) : ''} ${q(rel)}
rm -rf .unpack .upload.zip`, { timeoutMs: 5 * 60_000, onData: write, failCode: 'EXTRACT_FAILED' });
    } else {
      step('create');
      await run(ctx, instance, `mkdir -p ${q(rel)} ${q(`${dir}/shared`)}`, { failCode: 'UPLOAD_FAILED' });
      for (const [name, content] of source.files) await writeFile(ctx, instance, `${rel}/${name}`, content);
    }

    const stored = await readFile(ctx, instance, `${dir}/app.json`);
    const pkg = JSON.parse((await readFile(ctx, instance, `${rel}/package.json`)) || '{}');
    const { apps } = await overview(ctx, instance);
    if (stored) {
      settings = normSettings(JSON.parse(stored).settings);
      assertPortFree(apps, app, settings.port);
    } else {
      const envText = (await readFile(ctx, instance, `${dir}/shared/.env`)) || (await readFile(ctx, instance, `${rel}/.env`));
      settings = { ...detectSettings(pkg), ...defaults, port: choosePort(apps, app, envText) };
      await saveSettings(ctx, instance, app, settings);
    }

    step('link');
    // Le premier `.env` livré dans l'archive amorce le fichier partagé ; ensuite le fichier partagé fait foi.
    await run(ctx, instance, `set -e
cd ${q(rel)}
${keepEnvScript(previous)}
if [ ! -s ../../shared/.env ] && [ -f .env ]; then cp .env ../../shared/.env; fi
touch ../../shared/.env && chmod 600 ../../shared/.env
rm -rf .env && ln -s ${q(`${dir}/shared/.env`)} .env
${settings.persistent.map((p) => `if [ ! -e ${q(`${dir}/shared/${p}`)} ]; then mkdir -p "$(dirname ${q(`${dir}/shared/${p}`)})"; if [ -d ${q(p)} ]; then cp -a ${q(p)} ${q(`${dir}/shared/${p}`)}; else mkdir ${q(`${dir}/shared/${p}`)}; fi; fi
rm -rf ${q(p)} && mkdir -p "$(dirname ${q(p)})" && ln -s ${q(`${dir}/shared/${p}`)} ${q(p)}`).join('\n')}`, { onData: write, failCode: 'LINK_FAILED' });

    step('install');
    await run(ctx, instance, `cd ${q(rel)} && unset NODE_ENV && if [ -f package-lock.json ]; then timeout -k 10 900 npm ci --no-audit --no-fund; else timeout -k 10 900 npm install --no-audit --no-fund; fi 2>&1`,
      { timeoutMs: 16 * 60_000, onData: write, failCode: 'INSTALL_FAILED' });
    if (settings.buildScript) {
      step('build');
      await run(ctx, instance, `cd ${q(rel)} && timeout -k 10 900 npm run ${q(settings.buildScript)} 2>&1`, { timeoutMs: 16 * 60_000, onData: write, failCode: 'BUILD_FAILED' });
    }

    step('start');
    await switchCurrent(ctx, instance, dir, id);
    switched = true;
    await applyPm2(ctx, instance, app, settings, { write });
    step('health');
    await checkHealth(ctx, instance, app, settings);
  } catch (e) {
    if (switched && !previous && (e.code === 'UNHEALTHY' || e.code === 'PM2_FAILED')) {
      write('\nThe application did not start. It is kept: configure it (.env), then restart it.\n');
      emit(ctx, instance, 'deploy-not-started', { app, release: id, code: e.code }, 'warning');
      return { app, release: id, started: false };
    }
    if (switched) {
      step('rollback');
      try {
        if (previous) {
          await switchCurrent(ctx, instance, dir, previous);
          await applyPm2(ctx, instance, app, settings, { write, restart: true });
          emit(ctx, instance, 'rolled-back', { app, release: previous }, 'warning');
        } else {
          await run(ctx, instance, `pm2 delete ${q(app)} >/dev/null 2>&1 || true; pm2 save --force >/dev/null; rm -f ${q(`${dir}/current`)} ${q(`${dir}/.applied`)}`);
        }
      } catch (re) { write(`rollback: ${re.code ?? 'error'}\n`); }
    }
    await run(ctx, instance, `rm -rf ${q(rel)} ${q(`${dir}/.unpack`)} ${q(`${dir}/.upload.zip`)}`, { allowFail: true }).catch(() => {});
    emit(ctx, instance, 'deploy-failed', { app, code: e.code ?? 'error' }, 'warning');
    throw e;
  }
  await run(ctx, instance, `cd ${q(`${dir}/releases`)} && ls -1 | sort -r | grep -vx ${q(id)} | tail -n +${KEEP_RELEASES} | xargs -r rm -rf --`, { allowFail: true });
  emit(ctx, instance, 'deploy-succeeded', { app, release: id });
  return { app, release: id };
}

/** Refuse un nom déjà pris : dossier du module ou processus PM2 externe. */
export async function assertNewApp(ctx, instance, app) {
  const dir = dirOf(instance, app);
  const { processes } = await overview(ctx, instance);
  const exists = (await run(ctx, instance, `test -e ${q(dir)} && echo exists || true`)).stdout.trim() === 'exists';
  if (exists || processes.some((p) => p.name === app)) throw new PmError('app_exists');
}

/** Nouveau projet à partir d'un modèle, sans archive. Un échec ne laisse rien sur la cible. */
export async function createApp(ctx, instance, app, template, io) {
  const files = templateFiles(template, appName(app));
  await assertNewApp(ctx, instance, app);
  await forgetSource(ctx, instance, app);
  try {
    return await deploy(ctx, instance, app, { files }, io);
  } catch (e) {
    await run(ctx, instance, `rm -rf ${q(dirOf(instance, app))}`, { allowFail: true }).catch(() => {});
    throw e;
  }
}

/** `npm install` dans la version en service, puis redémarrage (dépendances modifiées depuis le gestionnaire de fichiers). */
export async function installDeps(ctx, instance, app, { step, write }) {
  const a = await getApp(ctx, instance, app);
  if (!a.current) throw new PmError('not_deployed');
  step('install');
  await run(ctx, instance, `cd ${q(`${dirOf(instance, app)}/current`)} && unset NODE_ENV && timeout -k 10 900 npm install --no-audit --no-fund 2>&1`,
    { timeoutMs: 16 * 60_000, onData: write, failCode: 'INSTALL_FAILED' });
  const settings = normSettings(a.settings);
  step('start');
  await applyPm2(ctx, instance, app, settings, { write, restart: true });
  step('health');
  await checkHealth(ctx, instance, app, settings);
  emit(ctx, instance, 'action', { app, action: 'install' });
  return { app };
}

/** Monte (ou démonte) la version en service dans le gestionnaire de fichiers. */
export async function mount(ctx, instance, app, enabled) {
  if (!ctx.storageMounts) throw new PmError('mount_unsupported');
  const a = await getApp(ctx, instance, app);
  if (enabled && !a.current) throw new PmError('not_deployed');
  await setMounted(ctx, instance, app, enabled);
  emit(ctx, instance, 'action', { app, action: enabled ? 'mount' : 'unmount' });
  return { app, mounted: !!enabled };
}

export async function rollback(ctx, instance, app, release, { step, write }) {
  releaseId(release);
  const a = await getApp(ctx, instance, app);
  if (!a.releases.includes(release) || release === a.current) throw new PmError('invalid_release');
  const dir = dirOf(instance, app);
  const settings = normSettings(a.settings);
  step('start');
  await switchCurrent(ctx, instance, dir, release);
  try {
    await applyPm2(ctx, instance, app, settings, { write, restart: true });
    step('health');
    await checkHealth(ctx, instance, app, settings);
  } catch (e) {
    if (a.current) { await switchCurrent(ctx, instance, dir, a.current); await applyPm2(ctx, instance, app, settings, { write, restart: true }); }
    throw e;
  }
  emit(ctx, instance, 'rolled-back', { app, release }, 'warning');
  return { app, release };
}

/** Efface une version conservée ; celle en service est refusée. */
export async function removeRelease(ctx, instance, app, release, { step }) {
  releaseId(release);
  const a = await getApp(ctx, instance, app);
  if (!a.releases.includes(release)) throw new PmError('invalid_release');
  if (release === a.current) throw new PmError('release_in_service');
  step('delete');
  await run(ctx, instance, `rm -rf -- ${q(`${dirOf(instance, app)}/releases/${release}`)}`, { timeoutMs: 120_000 });
  emit(ctx, instance, 'action', { app, action: 'delete-release', release });
  return { app, release };
}

export async function updateSettings(ctx, instance, app, input) {
  const a = await getApp(ctx, instance, app);
  const settings = normSettings(input);
  assertPortFree((await overview(ctx, instance)).apps, app, settings.port);
  await saveSettings(ctx, instance, app, settings);
  if (a.current) await applyPm2(ctx, instance, app, settings);
  emit(ctx, instance, 'action', { app, action: 'settings' });
  return settings;
}

export const ACTIONS = ['start', 'stop', 'restart', 'reload', 'scale', 'delete'];

/** Action PM2 sur un processus (application du module ou processus externe, sauf scale/delete réservés au module). */
export async function control(ctx, instance, name, action, { instances } = {}) {
  procName(name);
  if (!ACTIONS.includes(action)) throw new PmError('invalid_action');
  const o = await overview(ctx, instance);
  const app = o.apps.find((a) => a.name === name);
  const running = o.processes.some((p) => p.name === name);
  if (!app && !running) throw new PmError('NOT_FOUND');
  if (!app && (action === 'scale' || action === 'delete')) throw new PmError('external_process');
  const dir = app ? dirOf(instance, name) : null;

  if (action === 'scale') {
    const settings = normSettings({ ...app.settings, instances });
    if (settings.execMode !== 'cluster') throw new PmError('cluster_needs_script');
    await saveSettings(ctx, instance, name, settings);
    await applyPm2(ctx, instance, name, settings);
  } else if (action === 'delete') {
    await run(ctx, instance, `pm2 delete ${q(name)} >/dev/null 2>&1 || true; pm2 save --force >/dev/null; rm -rf ${q(dir)}`, { timeoutMs: 120_000 });
    await removeProject(ctx, instance, name);
    await forgetSource(ctx, instance, name);
  } else if (app && !running) {
    if (action === 'stop') return { ok: true };
    if (!app.current) throw new PmError('not_deployed');
    await applyPm2(ctx, instance, name, normSettings(app.settings));
  } else {
    await run(ctx, instance, `pm2 ${action} ${q(name)} && pm2 save --force >/dev/null`, { timeoutMs: 120_000, failCode: 'PM2_FAILED' });
  }
  emit(ctx, instance, 'action', { app: name, action });
  return { ok: true };
}

export async function readEnv(ctx, instance, app) {
  await getApp(ctx, instance, app);
  return readFile(ctx, instance, `${dirOf(instance, app)}/shared/.env`);
}
export async function writeEnv(ctx, instance, app, content) {
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_ENV_BYTES || content.includes('\0')) throw new PmError('invalid_env_value');
  await writeFile(ctx, instance, `${dirOf(instance, app)}/shared/.env`, content, '600');
  emit(ctx, instance, 'action', { app, action: 'env' });
}

export async function runScript(ctx, instance, app, script, { step, write }) {
  scriptName(script);
  const a = await getApp(ctx, instance, app);
  if (!a.scripts.some((s) => s.name === script)) throw new PmError('invalid_script');
  step(`npm run ${script}`);
  await run(ctx, instance, `cd ${q(`${dirOf(instance, app)}/current`)} && timeout -k 10 600 npm run ${q(script)} 2>&1`, { timeoutMs: 11 * 60_000, onData: write, failCode: 'SCRIPT_FAILED' });
  emit(ctx, instance, 'action', { app, action: `script:${script}` });
  return { app, script };
}

/** Dernières lignes de journal, valeurs du `.env` masquées. */
export async function logs(ctx, instance, name, lines = 200) {
  procName(name);
  const n = Math.min(1000, Math.max(1, Math.trunc(Number(lines)) || 200));
  const r = await runNode(ctx, instance, LOGS, [name, String(n)]);
  if (!r.found) throw new PmError('NOT_FOUND');
  let env = '';
  try { env = await readFile(ctx, instance, `${dirOf(instance, name)}/shared/.env`); } catch { /* processus externe */ }
  const clean = (l) => l.map((x) => redactWith(stripVTControlCharacters(x), env).slice(0, 4000));
  return { out: clean(r.out), err: clean(r.err) };
}
