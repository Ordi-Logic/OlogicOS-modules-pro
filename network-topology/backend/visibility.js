// Cloisonnement par utilisateur : une instance privée d'autrui ne doit rien révéler (nœuds, noms, IP, MAC, positions).

/** Instances visibles par l'utilisateur d'une requête ; `null` = pas de restriction (admin, système). Refus par défaut. */
export async function visibleInstanceIds(ctx, user) {
  if (user?.role === 'admin') return null;
  const userId = user?._id ?? user?.id;
  if (!userId) return []; // utilisateur inconnu : rien, jamais tout
  const r = await ctx.mcp.callTool('ologicos_list_instances', {}, { actor: 'topology-view', userId: String(userId), role: user.role, readOnly: true });
  return r.found && !r.isError && Array.isArray(r.value) ? r.value.map((i) => String(i.instanceId)) : [];
}

export const seesAll = (graph, facts, ids) => facts.every((f) => ids.has(String(f.source.instanceId)))
  && graph.nodes.every((n) => (n.sources ?? []).every((s) => ids.has(String(s.instanceId))));

// Voisin importé (`man:nb:<id>`) : son libellé vient d'une source, contrairement aux nœuds saisis à la main.
const imported = (key) => key.startsWith('man:nb:');

/** Nœuds et liens manuels à corréler pour une vue : un voisin importé exige qu'une source visible le découvre. */
export function visibleManual(layout, facts, correlate) {
  const found = new Set(correlate(facts, {}).nodes.map((n) => n.key));
  return { manualNodes: (layout.manualNodes ?? []).filter((n) => !imported(n.key) || found.has(n.key.slice(4))), manualEdges: layout.manualEdges };
}

const isHidden = (view) => {
  const keys = new Set(view.nodes.map((n) => n.key));
  return (key) => !keys.has(key) && (!key.startsWith('man:') || imported(key));
};

/** Layout global sans les équipements que la vue ne contient pas (les clés portent des MAC et des IP). */
export function redactLayout(layout, view) {
  const hidden = isHidden(view);
  return {
    ...layout,
    positions: Object.fromEntries(Object.entries(layout.positions ?? {}).filter(([k]) => !hidden(k))),
    manualNodes: (layout.manualNodes ?? []).filter((n) => !hidden(n.key)),
    manualEdges: (layout.manualEdges ?? []).filter((e) => !hidden(e.a) && !hidden(e.b)),
    groups: (layout.groups ?? []).map((g) => ({ ...g, nodeKeys: (g.nodeKeys ?? []).filter((k) => !hidden(k)) })),
    collapsed: (layout.collapsed ?? []).filter((k) => !hidden(k)),
  };
}

/** Écriture depuis une vue restreinte : ce que l'auteur ne voit pas est conservé tel quel. */
export function mergeHidden(next, stored, view) {
  const hidden = isHidden(view);
  const groups = new Map((stored.groups ?? []).map((g) => [g.id, g]));
  return {
    ...next,
    positions: { ...next.positions, ...Object.fromEntries(Object.entries(stored.positions ?? {}).filter(([k]) => hidden(k))) },
    manualNodes: [...next.manualNodes.filter((n) => !hidden(n.key)), ...(stored.manualNodes ?? []).filter((n) => hidden(n.key))],
    manualEdges: [...next.manualEdges.filter((e) => !hidden(e.a) && !hidden(e.b)), ...(stored.manualEdges ?? []).filter((e) => hidden(e.a) || hidden(e.b))],
    groups: next.groups.map((g) => ({ ...g, nodeKeys: [...new Set([...g.nodeKeys.filter((k) => !hidden(k)), ...(groups.get(g.id)?.nodeKeys ?? []).filter(hidden)])] })),
    collapsed: [...new Set([...next.collapsed.filter((k) => !hidden(k)), ...(stored.collapsed ?? []).filter(hidden)])],
  };
}
