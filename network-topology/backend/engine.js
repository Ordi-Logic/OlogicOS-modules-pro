import { collectFacts } from './facts.js';
import { correlate } from './correlator.js';
import { summarize } from './graph.js';
import { seesAll, visibleManual } from './visibility.js';

/** Reconstruit le graphe (jamais d'exception). Module de visualisation : seul `rebuilt` (info, non persisté) est émis, jamais d'alerte. */
export function createEngine(ctx, store, deps = {}) {
  const collect = deps.collect ?? collectFacts; const correlateFn = deps.correlate ?? correlate;
  let graph = null; let building = null; let lastAt = 0; let cache = new Map(); let failed = []; let cfg = { autoRebuildSec: 60, offlineRetentionDays: 14 };
  let collected = false; const views = new WeakMap(); // graphe global -> (instances visibles -> graphe restreint)

  async function build({ signal } = {}) {
    if (building) return building;
    building = (async () => {
      try {
        const got = await collect(ctx, { signal, previous: cache });
        cache = got.cache; failed = got.failed; collected = true;
        const layout = await store.getLayout('global').catch(() => ({}));
        const g = correlateFn(got.facts, { manualNodes: layout.manualNodes, manualEdges: layout.manualEdges });
        g.builtAt = Date.now(); g.failedSources = failed;
        await trackKnown(g).catch((e) => ctx.logger?.warn?.({ code: e.code }, 'topology known nodes'));
        graph = g; lastAt = Date.now();
        await store.saveSnapshot(g).catch(() => {});
        ctx.events.emit('network-topology.rebuilt', { nodes: g.nodes.length, edges: g.edges.length, anomalies: g.anomalies.length }, {});
        return g;
      } finally { building = null; }
    })();
    return building;
  }

  const eligible = (n) => !n.manual && (n.meta?.discovered || n.meta?.wifi || n.role === 'endpoint' || n.role === 'iot');

  /** Mémorise les clients vus et réinjecte ceux absents en `offline` (passif : aucun événement, aucune alerte). */
  async function trackKnown(g) {
    const now = Date.now();
    const edgeOf = (k) => g.edges.find((e) => e.a.node === k || e.b.node === k) ?? null;
    await store.upsertKnown(g.nodes.filter(eligible).map((n) => ({ key: n.key, node: n, edge: edgeOf(n.key), seenAt: now })));
    addOffline(g, await store.listKnown());
  }

  function addOffline(g, known, keepEdge = () => true) {
    const now = Date.now(); const keys = new Set(g.nodes.map((n) => n.key));
    const days = Number.isFinite(cfg.offlineRetentionDays) ? cfg.offlineRetentionDays : 14;
    const liveIds = new Set(g.nodes.flatMap((n) => [...(n.macs ?? []), ...(n.ips ?? [])]));
    for (const k of known) {
      if (keys.has(k.key) || !k.node || now - k.lastSeenAt > days * 86_400_000) continue;
      if ([...(k.node.macs ?? []), ...(k.node.ips ?? [])].some((id) => liveIds.has(id))) continue; // déjà représenté (ex. importé en nœud manuel)
      const anchor = k.edge ? (k.edge.a.node === k.key ? k.edge.b.node : k.edge.a.node) : null;
      g.nodes.push({ ...k.node, status: 'offline', level: null, dim: false, meta: { ...k.node.meta, offline: true, lastSeenAt: k.lastSeenAt } });
      if (anchor && keys.has(anchor) && keepEdge(anchor)) g.edges.push({ ...k.edge, status: 'unknown', rxBps: null, txBps: null, offline: true });
    }
  }

  /**
   * Graphe d'un utilisateur : recorrélé à partir des seules sources visibles (filtrer le graphe global ne suffirait pas,
   * un nœud fusionné garde le nom ou l'IP appris d'une source privée).
   */
  async function viewFor(global, visible) {
    const ids = new Set(visible.map(String));
    const facts = [...cache.values()];
    if (seesAll(global, facts, ids)) return global;
    const own = facts.filter((f) => ids.has(String(f.source.instanceId)));
    const layout = await store.getLayout('global').catch(() => ({}));
    const g = correlateFn(own, visibleManual(layout, own, correlateFn));
    g.builtAt = global.builtAt; g.failedSources = (global.failedSources ?? []).filter((id) => ids.has(id.slice(id.indexOf(':') + 1)));
    const shown = (n) => n?.sources?.length > 0 && n.sources.every((s) => ids.has(String(s.instanceId)));
    const globalByKey = new Map(global.nodes.map((n) => [n.key, n]));
    // Absents : seulement ceux connus uniquement par des sources visibles (le lien mémorisé suit la même règle pour son ancre).
    const known = (await store.listKnown().catch(() => [])).filter((k) => shown(k.node));
    addOffline(g, known, (anchor) => shown(globalByKey.get(anchor)));
    return g;
  }

  return {
    cfg, build,
    setConfig(c) { cfg = { ...cfg, ...c }; },
    due() { return !graph || Date.now() - lastAt >= cfg.autoRebuildSec * 1000; },
    /** `visible` : identifiants d'instances visibles par l'appelant ; `null` (admin, système) = graphe global. */
    async get({ maxAgeMs = 30_000, visible = null } = {}) {
      if (!graph) graph = await store.loadSnapshot().catch(() => null);
      // Un graphe relu du snapshot n'a pas ses facts : la vue restreinte exige une collecte depuis le démarrage.
      if (!graph || Date.now() - (graph.builtAt ?? 0) > maxAgeMs || (visible && !collected)) await build({ signal: undefined }).catch(() => {});
      const empty = { nodes: [], edges: [], anomalies: [], sources: [], builtAt: null, failedSources: visible ? [] : failed };
      if (!visible) return graph ?? empty;
      if (!graph || !collected) return empty;
      let byUser = views.get(graph);
      if (!byUser) views.set(graph, (byUser = new Map()));
      const key = [...visible].map(String).sort().join(',');
      if (!byUser.has(key)) byUser.set(key, viewFor(graph, visible).catch((e) => { byUser.delete(key); throw e; }));
      return byUser.get(key);
    },
    summary: () => summarize(graph ?? { nodes: [], edges: [], anomalies: [] }),
  };
}
