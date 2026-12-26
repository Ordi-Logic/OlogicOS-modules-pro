// Moteur : collecte (système), lecture filtrée par lecteur, corrections approuvées.
import { collectSources } from './facts.js';
import { buildFindings, buildPaths, countBySeverity, mergeHosts, score } from './rules.js';
import { fixFor } from './fixes.js';

const HISTORY_EVERY_MS = 3_600_000;
const FIX_TIMEOUT_MS = 15 * 60_000;
const fail = (code) => Object.assign(new Error(code), { code });

export function createEngine(ctx, store, { now = () => Date.now() } = {}) {
  let sources = null; let builtAt = 0; let historyAt = 0; let knownCritical = null; let building = null;
  let everyMs = 15 * 60_000; let running = null; let lastRun = null;

  const load = async () => (sources ??= await store.loadSources());

  async function collect({ signal, only } = {}) {
    const previous = await load();
    sources = await collectSources(ctx, { signal, previous, only });
    builtAt = now();
    await store.saveSources(sources);
    const findings = buildFindings(sources);
    const critical = new Set(findings.filter((f) => f.severity === 'critical').map((f) => f.id));
    const fresh = knownCritical ? [...critical].filter((id) => !knownCritical.has(id)).length : 0;
    knownCritical = critical;
    // Événements sans aucun nom : ils ne sont pas filtrés par propriétaire d'instance.
    ctx.events.emit('security-shield.scanned', { sources: sources.length }, {});
    if (fresh) ctx.events.emit('security-shield.new-critical', { count: fresh }, { severity: 'warning', persist: true });
    if (now() - historyAt > HISTORY_EVERY_MS) {
      historyAt = now();
      await store.addHistory(findings.map((f) => ({ instanceId: f.instanceId, severity: f.severity })));
      await store.purge();
    }
    return sources;
  }
  /** Une collecte à la fois : une collecte ciblée (après correction) attend la précédente au lieu de la chevaucher. */
  const build = (opts = {}) => {
    if (!opts.only && building) return building;
    const next = (building ?? Promise.resolve()).catch(() => {}).then(() => collect(opts));
    building = next;
    next.catch(() => {}).then(() => { if (building === next) building = null; });
    return next;
  };

  /** Instances que le lecteur peut voir (propriété, visibilité, modules autorisés) : c'est le cœur qui en décide. */
  async function visibleIds(principal) {
    const r = await ctx.mcp.callTool('ologicos_list_instances', {}, { ...principal, readOnly: true });
    if (!r.found || r.isError || !Array.isArray(r.value)) throw fail('UNAVAILABLE');
    return new Set(r.value.map((i) => String(i.instanceId)));
  }

  /** Vue d'un lecteur : les faits sont filtrés AVANT l'analyse, rien de caché ne peut transparaître (nom d'hôte, chemin, score). */
  async function view(principal) {
    const ids = await visibleIds(principal);
    const mine = (await load()).filter((s) => ids.has(s.instanceId));
    let exposures = [];
    try { exposures = (await ctx.exposure?.list?.()) ?? []; } catch { /* registre indisponible */ }
    exposures = exposures.filter((x) => ids.has(String(x.instanceId)) || (x.moduleId === 'core' && principal.role === 'admin'))
      .map((x) => ({ host: x.host ?? x['hôte'], port: x.port, subdomain: x.subdomain ?? x['sous-domaine'], domain: x.domain }));
    const merged = mergeHosts(mine);
    const findings = buildFindings(mine, merged);
    return {
      ids, findings, paths: buildPaths(mine, exposures, findings, merged),
      sources: mine.map(({ facts, ...s }) => ({ ...s, blind: facts?.blind ?? [] })), withData: mine.filter((s) => s.facts).length,
    };
  }

  const publicFinding = ({ ref: _ref, ...f }, admin) => ({ ...f, fixable: admin && !!fixFor({ ...f, ref: _ref }) });

  async function summary(principal) {
    const v = await view(principal);
    return {
      score: score(v.findings, v.withData), counts: countBySeverity(v.findings), paths: v.paths.filter((p) => p.severity).length,
      sources: v.sources, degraded: v.sources.some((s) => !s.ok), builtAt: builtAt ? new Date(builtAt).toISOString() : null,
    };
  }
  async function findings(principal) { const v = await view(principal); return v.findings.map((f) => publicFinding(f, principal.role === 'admin')); }
  async function paths(principal) {
    const v = await view(principal);
    const by = new Map(v.findings.map((f) => [f.id, publicFinding(f, principal.role === 'admin')]));
    return v.paths.map(({ findingIds, ...p }) => ({ ...p, findings: findingIds.map((id) => by.get(id)) }));
  }
  async function history(principal) {
    const ids = await visibleIds(principal);
    return (await store.history()).reverse().map((h) => {
      const items = h.items.filter((i) => ids.has(i.instanceId));
      return { ts: new Date(h.ts).toISOString(), score: score(items, ids.size), counts: countBySeverity(items) };
    });
  }

  async function plan(principal, findingId) {
    if (principal.role !== 'admin') throw fail('FORBIDDEN');
    const finding = (await view(principal)).findings.find((f) => f.id === findingId);
    if (!finding) throw fail('FINDING_NOT_FOUND');
    const fix = fixFor(finding);
    if (!fix) throw fail('NOT_FIXABLE');
    return { finding, fix };
  }

  /** Ce que la carte de confirmation affiche, avec le test à blanc du cœur (droits, schéma, gardes des autres modules). */
  async function preview(principal, findingId) {
    const { finding, fix } = await plan(principal, findingId);
    const check = await ctx.mcp.precheck(fix.tool, fix.args, principal);
    return { finding: publicFinding(finding, true), tool: fix.tool, args: fix.args, effect: fix.effect, ok: check?.ok === true, message: check?.ok ? null : String(check?.message ?? '').slice(0, 500) };
  }

  /**
   * Lance UNE correction, avec les droits de la personne qui approuve. La promesse `done` rend le résultat final :
   * `fixed` seulement si la nouvelle collecte ne retrouve plus le constat.
   */
  async function apply(principal, findingId) {
    if (running) throw fail('BUSY');
    running = { findingId, status: 'starting' };
    let finding; let fix;
    try {
      ({ finding, fix } = await plan(principal, findingId));
      const check = await ctx.mcp.precheck(fix.tool, fix.args, principal);
      if (check?.ok !== true) throw fail('REFUSED');
    } catch (e) { running = null; throw e; }
    const run = { findingId, tool: fix.tool, instanceId: finding.instanceId, userId: principal.userId ?? null, status: 'running', startedAt: new Date(now()).toISOString() };
    running = run;
    const done = (async () => {
      let status = 'failed';
      try {
        const r = await ctx.mcp.callTool(fix.tool, fix.args, { ...principal, signal: AbortSignal.timeout(FIX_TIMEOUT_MS) });
        if (r.found && !r.isError) {
          const after = await build({ only: finding.instanceId });
          const source = after.find((s) => s.instanceId === finding.instanceId);
          // Une redirection devenue illisible n'est pas une redirection supprimée.
          const unread = finding.kind.startsWith('nat.') && source?.facts?.blind?.includes('port-forwards');
          const still = !source?.ok || unread || buildFindings([source]).some((f) => f.id === findingId);
          status = still ? 'unverified' : 'fixed';
        }
      } catch { /* code déjà journalisé par le cœur */ }
      const finished = { ...run, status, finishedAt: new Date(now()).toISOString() };
      running = null; lastRun = finished;
      await store.audit(finished);
      ctx.events.emit('security-shield.fix-finished', { status }, { instanceId: finished.instanceId, severity: status === 'failed' ? 'warning' : 'info', persist: true });
      return finished;
    })();
    return { run, done };
  }

  return {
    build, summary, findings, paths, history, preview, apply,
    runs: async (principal) => {
      const ids = await visibleIds(principal);
      const pick = (r) => (r && ids.has(r.instanceId) ? r : null);
      return { running: pick(running), last: pick(lastRun) };
    },
    setInterval: (minutes) => { if (Number.isFinite(minutes)) everyMs = Math.max(1, minutes) * 60_000; },
    due: () => now() - builtAt >= everyMs,
  };
}
