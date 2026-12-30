// Chargement d'un projet depuis un dépôt (URL GitHub saisie, ou instance d'un module fournisseur) : commit résolu, projet
// Node.js vérifié, puis même enchaînement que le ZIP.
import { PmError, appName, normConfig, MAX_ZIP_BYTES } from './validate.js';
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

/** Lecture d'un commit : `package.json` puis archive, par l'URL GitHub saisie ou par le module fournisseur. */
const githubReader = (ctx, { repo, sha, token }) => ({
  readPackage: () => readPackage(ctx, { repo, sha, token }),
  downloadZip: () => downloadZip(ctx, { repo, sha, token }),
});

const providerReader = (ctx, { source, repo, sha }, principal) => ({
  async readPackage() {
    let text;
    try { text = await ctx.repositories.readFile(source, repo, sha, 'package.json', principal); }
    catch (e) { if (e.code === 'repo_not_found') throw new PmError('no_package_json'); throw e; }
    let pkg;
    try { pkg = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new PmError('not_node_project'); }
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) throw new PmError('not_node_project');
    return pkg;
  },
  downloadZip: () => ctx.repositories.archive(source, repo, sha, principal, { maxBytes: MAX_ZIP_BYTES }),
});

async function load(ctx, instance, app, { repo, ref, sha, tag = null, token = null, source = null }, reader, io, { isNew }) {
  io.step('download');
  const pkg = await reader.readPackage();
  const zip = await reader.downloadZip();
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
  try { await saveSource(ctx, instance, app, { repo, ref, sha, tag, release, token, source }); } catch { io.write('source: not saved\n'); }
  return { ...done, repo, ref, sha, tag };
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
    const meta = { repo, ...commit, token };
    return load(ctx, instance, app, meta, githubReader(ctx, meta), io, { isNew });
  };
}

/** Dépôt d'une instance github / gitea choisie dans la liste : droits de l'appelant vérifiés par le cœur, avant l'opération. */
export async function prepareRepository(ctx, instance, name, input, principal) {
  if (!ctx.repositories) throw new PmError('no_repository_source');
  const app = appName(name);
  const { apps } = await A.overview(ctx, instance);
  const isNew = !apps.some((a) => a.name === app);
  if (isNew) await A.assertNewApp(ctx, instance, app);
  const { source, repo } = input;
  const commit = await ctx.repositories.resolve(source, repo, input.ref, principal);
  const meta = { source, repo, ...commit };
  return (io) => load(ctx, instance, app, meta, providerReader(ctx, meta, principal), io, { isNew });
}

/** → { upToDate: true, sha } ou { upToDate: false, run } (à exécuter dans une opération). */
export async function prepareUpdate(ctx, instance, name, input = {}) {
  const app = appName(name);
  const given = gitToken(input.token);
  const found = await A.getApp(ctx, instance, app);
  const source = await getSource(ctx, instance, app);
  if (!source) throw new PmError('no_github_source');
  // Liaison déjà autorisée à sa création : le redéploiement est un usage système du module fournisseur.
  const linked = source.source ?? null;
  if (linked && !ctx.repositories) throw new PmError('no_repository_source');
  const token = linked ? null : given ?? unsealToken(ctx, instance, source);
  const commit = linked
    ? await ctx.repositories.resolve(linked, source.repo, source.ref, null)
    : await resolveCommit(ctx, { repo: source.repo, ref: source.ref, token });
  // Après un retour arrière, le même commit se redéploie.
  if (commit.sha === source.sha && found.current === source.release) {
    if (given && !linked) await saveSource(ctx, instance, app, { ...source, token });
    return { upToDate: true, sha: commit.sha };
  }
  const meta = { repo: source.repo, ...commit, token, source: linked };
  const reader = linked ? providerReader(ctx, meta, null) : githubReader(ctx, meta);
  return { upToDate: false, run: (io) => load(ctx, instance, app, meta, reader, io, { isNew: false }) };
}
