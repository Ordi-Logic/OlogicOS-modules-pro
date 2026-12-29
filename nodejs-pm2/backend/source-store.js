// Source GitHub d'un projet : { app, repo, ref, sha, release, token scellé }. Collection distincte de `projects`,
// que `syncProjects` purge. Le jeton ne sort jamais du serveur.
const col = (ctx, instance) => ctx.db.forInstance(instance.id).collection('sources');
const aad = (instance, app) => `github:${instance.id}:${app}`;

export async function getSource(ctx, instance, app) {
  const doc = await col(ctx, instance).findOne({ app });
  return doc ?? null;
}
export const unsealToken = (ctx, instance, source) => (source?.token ? ctx.crypto.decrypt(source.token, aad(instance, source.app)) : null);

export async function saveSource(ctx, instance, app, { repo, ref, sha, release, token }) {
  const c = col(ctx, instance);
  await c.deleteOne({ app });
  await c.insertOne({ app, repo, ref, sha, release, token: token ? ctx.crypto.encrypt(token, aad(instance, app)) : null });
}
export async function forgetSource(ctx, instance, app) {
  try { await col(ctx, instance).deleteOne({ app }); } catch { /* remplacée au prochain chargement */ }
}
/** { app → { repo, ref, sha, hasToken } } */
export async function publicSources(ctx, instance) {
  try {
    const rows = await col(ctx, instance).find({}).toArray();
    return new Map(rows.map((s) => [s.app, { repo: s.repo, ref: s.ref, sha: s.sha, hasToken: !!s.token }]));
  } catch { return new Map(); }
}
