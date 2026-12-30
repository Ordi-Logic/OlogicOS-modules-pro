// Source d'un projet : { app, repo, ref (`@release` = dernière release, `tag` celui déployé), sha, tag, release, token scellé, source }. `source` = `<module>:<instanceId>` quand le
// dépôt vient d'un module fournisseur (github, gitea) : aucun jeton n'est alors mémorisé ici. Collection distincte de `projects`,
// que `syncProjects` purge. Le jeton ne sort jamais du serveur.
const col = (ctx, instance) => ctx.db.forInstance(instance.id).collection('sources');
const aad = (instance, app) => `github:${instance.id}:${app}`;

export async function getSource(ctx, instance, app) {
  const doc = await col(ctx, instance).findOne({ app });
  return doc ?? null;
}
export const unsealToken = (ctx, instance, source) => (source?.token ? ctx.crypto.decrypt(source.token, aad(instance, source.app)) : null);

export async function saveSource(ctx, instance, app, { repo, ref, sha, tag = null, release, token, source = null }) {
  const c = col(ctx, instance);
  await c.deleteOne({ app });
  await c.insertOne({ app, repo, ref, sha, tag, release, source, token: token ? ctx.crypto.encrypt(token, aad(instance, app)) : null });
}
export async function forgetSource(ctx, instance, app) {
  try { await col(ctx, instance).deleteOne({ app }); } catch { /* remplacée au prochain chargement */ }
}
/** { app → { repo, ref, sha, tag, hasToken, source } } */
export async function publicSources(ctx, instance) {
  try {
    const rows = await col(ctx, instance).find({}).toArray();
    return new Map(rows.map((s) => [s.app, { repo: s.repo, ref: s.ref, sha: s.sha, tag: s.tag ?? null, hasToken: !!s.token, source: s.source ?? null }]));
  } catch { return new Map(); }
}
