// Outils MCP : mêmes filtres de visibilité que l'interface. Erreurs = codes.
import { fromTool } from './principal.js';

const guard = async (fn) => { try { return await fn(); } catch (e) { throw new Error(e.code ?? 'error'); } };

export const getSummary = (_a, ctx) => guard(() => ctx.engine.summary(fromTool(ctx)));
export const listFindings = (a, ctx) => guard(async () => {
  const all = await ctx.engine.findings(fromTool(ctx));
  const found = a.severity ? all.filter((f) => f.severity === a.severity) : all;
  return { total: found.length, findings: found.slice(0, 100) };
});
export const getAttackPaths = (_a, ctx) => guard(async () => {
  const all = await ctx.engine.paths(fromTool(ctx));
  return { total: all.length, paths: all.slice(0, 50) };
});
/** La correction peut durer plus longtemps qu'un appel MCP : on répond dès qu'elle est lancée. */
export const applyFix = (a, ctx) => guard(async () => {
  const { run, done } = await ctx.engine.apply(fromTool(ctx), a.findingId);
  done.catch(() => {});
  return { ...run, note: 'Fix started. Follow it with security_shield_list_findings.' };
});
