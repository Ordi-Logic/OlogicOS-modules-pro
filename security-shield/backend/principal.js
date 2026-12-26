// Droits de la personne pour qui le module agit (jamais ceux du module).
export const fromRequest = (req) => {
  const u = req.currentUser ?? {};
  const modules = u.role === 'admin' || u.allowedModules === '*' || u.allowedModules === undefined ? ['*'] : u.allowedModules;
  return { actor: u.username ?? 'user', userId: String(u._id ?? u.id ?? ''), role: u.role, modules };
};
export const fromTool = (ctx) => {
  const p = ctx.principal ?? {};
  return { actor: 'mcp', modules: p.modules ?? [], ...(p.role ? { role: p.role } : {}), ...(p.userId ? { userId: p.userId } : {}) };
};
