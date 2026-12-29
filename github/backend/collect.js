// Collecte d'une instance. Les dépôts sont traités par lots, les plus anciens d'abord, pour étaler la charge sur les ticks.
// Une cible injoignable est un *résultat* ({status:'down'}), jamais une exception. Premier passage d'un dépôt : silencieux.
import { createHash } from 'node:crypto';
import { createClient } from './client.js';
import * as R from './read.js';
import { stateOf, persistSnapshot } from './state.js';

export const BATCH = 40;
const SECURITY_EVERY_MS = 15 * 60_000;
const REVIEW_AFTER_MS = 48 * 3_600_000;
const EXPIRY_WARN_MS = 7 * 86_400_000;
const QUOTA_RESERVE = 500; // gardé pour les actions de l'utilisateur
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
const CONFIG_ERRORS = new Set(['AUTH', 'FORBIDDEN', 'SSO_REQUIRED', 'ORG_TOKEN_POLICY', 'NOT_FOUND', 'invalid_owner']);

const intervalMs = (cfg) => Math.min(Math.max(Number(cfg.pollingIntervalSec) || 300, 120), 3600) * 1000;
const fingerprintOf = (cfg) => createHash('sha256').update(JSON.stringify([cfg.token, cfg.owner ?? '', cfg.repos ?? ''])).digest('hex');
const emitter = (ctx, instance) => (type, payload, severity) => ctx.events.emit(type, payload, { instanceId: instance.id, severity, persist: true });

/** Compare les nouvelles données d'un dépôt aux précédentes et émet les événements. `entry.seen` absent = amorçage muet. */
function transitions(emit, repo, entry, data) {
  const seen = entry.seen ?? { failing: new Set(), pulls: null, pending: new Set(), issues: null, release: undefined, alerts: {} };
  const primed = !!entry.seen;

  for (const run of data.runs ?? []) {
    if (run.status !== 'completed') continue;
    if (FAILED.has(run.conclusion) && !seen.failing.has(run.workflowId)) {
      seen.failing.add(run.workflowId);
      if (primed) emit('github.ci.failed', { repo, workflow: run.name, branch: run.branch, url: run.url }, 'warning');
    } else if (run.conclusion === 'success' && seen.failing.delete(run.workflowId) && primed) emit('github.ci.recovered', { repo, workflow: run.name }, 'info');
  }

  // Les numéros GitHub croissent : seul ce qui dépasse le plus grand déjà vu est nouveau.
  const fresh = (kind, items, event) => {
    const max = items.reduce((m, x) => Math.max(m, x.number), seen[kind] ?? 0);
    if (primed && seen[kind] !== null) for (const x of items) if (x.number > seen[kind]) emit(event, { repo, number: x.number, title: x.title, author: x.author }, 'info');
    seen[kind] = max;
  };
  if (data.pulls) {
    fresh('pulls', data.pulls, 'github.pr.opened');
    for (const p of data.pulls) {
      if (p.draft || p.reviewers === 0 || Date.now() - Date.parse(p.createdAt) < REVIEW_AFTER_MS || seen.pending.has(p.number)) continue;
      seen.pending.add(p.number);
      if (primed) emit('github.pr.review-pending', { repo, number: p.number, title: p.title }, 'warning');
    }
  }
  if (data.issues) fresh('issues', data.issues, 'github.issue.opened');

  if (data.releases) {
    const last = data.releases[0];
    if (primed && last && seen.release !== undefined && last.id > seen.release) emit('github.release.published', { repo, tag: last.tag, url: last.url }, 'info');
    seen.release = Math.max(seen.release ?? 0, last?.id ?? 0);
  }

  for (const kind of R.ALERT_KINDS) {
    const items = data.alerts?.[kind];
    if (!items) continue;
    const before = seen.alerts[kind];
    if (before !== undefined) {
      for (const a of items) {
        if (a.number > before) emit('github.security.alert', { repo, kind, number: a.number, severity: a.severity, summary: a.summary }, ['critical', 'high'].includes(a.severity) ? 'critical' : 'warning');
      }
    }
    seen.alerts[kind] = items.reduce((m, a) => Math.max(m, a.number), before ?? 0);
  }
  entry.seen = seen;
}

async function collectRepo(api, emit, st, info, now) {
  const entry = st.repos.get(info.fullName) ?? { at: 0, securityAt: 0, data: {} };
  st.repos.set(info.fullName, entry);
  const data = { ...entry.data };
  const errors = [];
  const section = async (key, fn) => {
    try { data[key] = await fn(); }
    catch (e) {
      if (e.code === 'RATE_LIMIT' || e.code === 'AUTH' || e.code === 'TIMEOUT') throw e;
      // 404 / 403 / 410 : fonction désactivée sur ce dépôt (Actions, issues…) ou non autorisée par le jeton.
      if (['NOT_FOUND', 'FORBIDDEN', 'http_410', 'http_451', 'conflict'].includes(e.code)) data[key] = null;
      else errors.push(e.code ?? 'error');
    }
  };
  await section('runs', () => R.listRuns(api, info.fullName, { branch: info.defaultBranch, latestOnly: true }));
  await section('pulls', () => R.listPulls(api, info.fullName));
  await section('issues', () => R.listIssues(api, info.fullName));
  await section('releases', () => R.listReleases(api, info.fullName));
  if (now - entry.securityAt >= SECURITY_EVERY_MS) {
    await section('alerts', () => R.listAlerts(api, info.fullName));
    entry.securityAt = now;
  }
  transitions(emit, info.fullName, entry, data);
  entry.data = data;
  entry.at = now;
  entry.error = errors[0] ?? null;
}

export function buildSnapshot(st, extra = {}) {
  const repos = (st.list?.repos ?? []).map((info) => {
    const e = st.repos.get(info.fullName);
    return {
      ...info, collectedAt: e?.at ? new Date(e.at).toISOString() : null, error: e?.error ?? null,
      runs: e?.data.runs ?? null, pulls: e?.data.pulls ?? null, issues: e?.data.issues ?? null, releases: e?.data.releases ?? null, alerts: e?.data.alerts ?? null,
    };
  });
  const sum = (fn) => repos.reduce((n, r) => n + fn(r), 0);
  return {
    ts: new Date().toISOString(), repos,
    truncated: st.list?.truncated ?? false, missing: st.list?.missing ?? [],
    counts: {
      repos: repos.length, collected: repos.filter((r) => r.collectedAt || r.archived).length,
      ciFailing: sum((r) => (r.runs?.some((x) => FAILED.has(x.conclusion)) ? 1 : 0)),
      pulls: sum((r) => r.pulls?.length ?? 0), issues: sum((r) => r.issues?.length ?? 0),
      alerts: sum((r) => R.ALERT_KINDS.reduce((n, k) => n + (r.alerts?.[k]?.length ?? 0), 0)),
    },
    ...extra,
  };
}

export function collect(instance, ctx, opts = {}) {
  const st = stateOf(instance.id);
  if (st.running) return st.running;
  st.running = run(instance, ctx, opts).finally(() => { st.running = null; });
  return st.running;
}

async function run(instance, ctx, { signal, force = false } = {}) {
  const st = stateOf(instance.id);
  const cfg = instance.config ?? {};
  const emit = emitter(ctx, instance);
  const fingerprint = fingerprintOf(cfg);
  if (st.fingerprint !== fingerprint) Object.assign(st, { fingerprint, list: null, listedAt: 0, repos: new Map() });
  const every = intervalMs(cfg);
  const now = Date.now();

  let api;
  try { api = createClient(cfg, ctx, { key: instance.id, signal }); } catch (e) { return finish(instance, ctx, st, 'down', e.code ?? 'AUTH'); }

  // Un échec de listage attend lui aussi l'intervalle suivant.
  const listDue = force || now - st.listedAt >= every - 1000;
  const due = () => (st.list?.repos ?? []).filter((r) => !r.archived && (force || now - (st.repos.get(r.fullName)?.at ?? 0) >= every - 1000))
    .sort((a, b) => (st.repos.get(a.fullName)?.at ?? 0) - (st.repos.get(b.fullName)?.at ?? 0));
  if (!listDue && !due().length) return { status: st.prevStatus ?? 'unknown', skipped: true };

  let error = null;
  try {
    if (listDue) {
      st.listedAt = now;
      st.list = await R.listRepos(api, cfg);
      const known = new Set(st.list.repos.map((r) => r.fullName));
      for (const k of st.repos.keys()) if (!known.has(k)) st.repos.delete(k);
    }
    st.failures = 0;
    for (const info of due().slice(0, BATCH)) {
      const { remaining } = api.meta();
      if (signal?.aborted || (remaining !== null && remaining < QUOTA_RESERVE)) break;
      await collectRepo(api, emit, st, info, now);
    }
  } catch (e) {
    error = e.code ?? 'error';
  }

  const { expiresOn } = api.meta();
  const left = expiresOn ? Date.parse(expiresOn) - now : NaN;
  if (Number.isFinite(left) && left < EXPIRY_WARN_MS) {
    if (!st.expiryAlerted) { st.expiryAlerted = true; emit('github.token.expiring', { expiresOn }, 'warning'); }
  } else if (st.expiryAlerted) { st.expiryAlerted = false; emit('github.token.recovered', {}, 'info'); }

  let status = [...st.repos.values()].some((r) => r.error) ? 'degraded' : 'ok';
  if (error) {
    if (error === 'RATE_LIMIT') status = 'degraded';
    else if (CONFIG_ERRORS.has(error) && !st.list) status = 'down';
    else if (error === 'AUTH') status = 'down';
    else status = ++st.failures >= 2 ? 'down' : 'degraded';
  }
  return finish(instance, ctx, st, status, error, api.meta());
}

async function finish(instance, ctx, st, status, error, meta = null) {
  const emit = emitter(ctx, instance);
  if (status === 'down' && st.prevStatus !== 'down') emit('github.down', { error }, 'warning');
  else if (status !== 'down' && st.prevStatus === 'down') emit('github.recovered', {}, 'info');
  st.prevStatus = status;
  const snapshot = buildSnapshot(st, {
    status, ...(error ? { error } : {}),
    quota: meta ? { remaining: meta.remaining, resetAt: meta.resetAt ? new Date(meta.resetAt).toISOString() : null } : null,
    token: meta?.expiresOn ? { expiresOn: meta.expiresOn } : null,
  });
  st.snapshot = snapshot;
  await persistSnapshot(ctx, instance.id, snapshot);
  ctx.events.emit('github.metrics', { status, ...snapshot.counts }, { instanceId: instance.id, severity: 'info', persist: false });
  return { status, error: error ?? undefined };
}
