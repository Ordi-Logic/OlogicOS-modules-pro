// Un rapport agit pour un utilisateur : le cœur borne alors les outils aux instances qu'il peut voir
// (les instances privées d'autrui restent invisibles). Sans utilisateur (système) : aucun filtrage.

/** Identité d'un utilisateur de session. Sans identifiant : refus par défaut (instances partagées seulement). */
export const identityOf = (user) => ({ userId: String(user?._id ?? user?.id ?? 'unknown'), role: user?.role ?? 'viewer' });

/** `ctx` dont tous les appels d'outils portent l'identité ; inchangé si `who` n'en a pas. */
export function asUser(ctx, who) {
  if (!who?.userId || !ctx.mcp) return ctx;
  const id = { userId: who.userId, role: who.role };
  return { ...ctx, mcp: { ...ctx.mcp, callTool: (name, args, o) => ctx.mcp.callTool(name, args, { ...o, ...id }) } };
}
