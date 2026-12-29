// Chargement d'un projet depuis GitHub : commit résolu, projet Node.js vérifié, puis même enchaînement que le ZIP.
import { PmError, appName, normConfig } from './validate.js';
import { parseRepo, gitToken, resolveCommit, readPackage, downloadZip } from './github.js';
import { inspectZip } from './zip.js';
import { detectSettings } from './ecosystem.js';
import { getSource, saveSource, forgetSource, unsealToken } from './source-store.js';
import * as A from './apps.js';
import { q, run } from './runner.js';

/** Un jeton mémorisé n'est repris que pour le même dépôt. */
const tokenFor = (ctx, instance, stored, repo) => (stored && stored.repo.toLowerCase() === repo.toLowerCase() ? unsealToken(ctx, instance, stored) : null);

/** `package.json` doit décrire une application lançable : `scripts.start`, point d'entrée présent, ou construit par `build`. */
export function assertNodeProject(pkg, files) {
  let settings;
  try { settings = detectSettings(pkg); } catch { throw new PmError('not_node_project'); }
  if (pkg.scripts?.start) return;
  const entry = settings.entry.replace(/^\.\//, '');
  if ([entry, `${entry}.js`, `${entry}/index.js`].some((f) => files.includes(f))) return;
  if (pkg.scripts?.build && typeof pkg.main === 'string') return;
  throw new PmError('not_node_project');
}

async function load(ctx, instance, app, { repo, ref, sha, token }, io, { isNew }) {
  io.step('download');
  const pkg = await readPackage(ctx, { repo, sha, token });
  const zip = await downloadZip(ctx, { repo, sha, token });
  io.step('validate');
  assertNodeProject(pkg, inspectZip(zip).files);
  if (isNew) await forgetSource(ctx, instance, app);
  let done;
  try {
    (done = await A.deploy(ctx, instance, app, zip, io, { defaults: pkg.scripts?.build ? { buildScript: 'build' } : {} }));
  } catch (e) {
    // Comme pour un modèle : un premier chargement en échec ne laisse rien sur la cible.
    if (isNew) await run(ctx, instance, `rm -rf ${q(`${normConfig(instance.config).baseDir}/${app}`)}`, { allowFail: true }).catch(() => {});
    throw e;
  }
  const { release } = done;
  try { await saveSource(ctx, instance, app, { repo, ref, sha, release, token }); } catch { io.write('source: not saved\n'); }
  return { ...done, repo, ref, sha };
}

/** Contrôles immédiats (400/409) puis travail à exécuter dans une opération. */
export async function prepareGithub(ctx, instance, name, input) {
  const app = appName(name);
  const { repo, ref } = parseRepo(input.repo, input.ref);
  const given = gitToken(input.token);
  const { apps } = await A.overview(ctx, instance);
  const isNew = !apps.some((a) => a.name === app);
  if (isNew) await A.assertNewApp(ctx, instance, app);
  const token = given ?? (isNew ? null : tokenFor(ctx, instance, await getSource(ctx, instance, app), repo));
  return async (io) => {
    io.step('resolve');
    const commit = await resolveCommit(ctx, { repo, ref, token });
    return load(ctx, instance, app, { repo, ...commit, token }, io, { isNew });
  };
}

/** → { upToDate: true, sha } ou { upToDate: false, run } (à exécuter dans une opération). */
export async function prepareUpdate(ctx, instance, name, input = {}) {
  const app = appName(name);
  const given = gitToken(input.token);
  const found = await A.getApp(ctx, instance, app);
  const source = await getSource(ctx, instance, app);
  if (!source) throw new PmError('no_github_source');
  const token = given ?? unsealToken(ctx, instance, source);
  const commit = await resolveCommit(ctx, { repo: source.repo, ref: source.ref, token });
  // Après un retour arrière, le même commit se redéploie.
  if (commit.sha === source.sha && found.current === source.release) {
    if (given) await saveSource(ctx, instance, app, { ...source, token });
    return { upToDate: true, sha: commit.sha };
  }
  return { upToDate: false, run: (io) => load(ctx, instance, app, { repo: source.repo, ...commit, token }, io, { isNew: false }) };
}
