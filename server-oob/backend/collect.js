import { createRedfish, normSystem, normThermal, normPower, normSel, normStorage, normMemory } from './redfish.js';
import { createIpmi } from './ipmi.js';
import { fetchSnmp } from './snmp.js';
import { normConfig, SNMP_VENDORS } from './validate.js';
import { stateOf, loadFan, pushSample, persistSnapshot } from './state.js';
import { enforceFailsafe, maxSafetyTemp } from './fan.js';

const SLOW_MS = 120_000; // disques, mémoire, SEL : beaucoup de requêtes (un iDRAC est lent)
const IDENTITY_MS = 30_000; // identité, firmware, LED
const IDENTITY_SNMP_MS = 300_000; // idem quand SNMP fournit les capteurs
const IDENTITY_RETRY_MS = 30_000;
const SNMP_FALLBACK_MAX_SEC = 60; // SNMP en échec : Redfish à pollingIntervalSec, sans dépasser ceci
const FAIL_BEFORE_DOWN = 2;
const HOT_HYSTERESIS_C = 3;
const wrap = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, code: e.code ?? 'error' }));
const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
const round1 = (n) => (n === null ? null : Math.round(n * 10) / 10);
const val = (r) => (r?.ok ? r.v : undefined);

const redfish = (cfg, ctx, st, signal) => createRedfish(cfg, ctx, { signal, ids: st.ids });

/** `sensors` : capteurs attendus de Redfish/IPMI (SNMP absent ou en échec). `system` : identité et LED à relire. */
async function fetchFast(cfg, ctx, signal, st, { sensors, system }) {
  const out = {};
  if (cfg.useRedfish && (sensors || system)) {
    const rf = redfish(cfg, ctx, st, signal);
    if (sensors) {
      const [sys, thermal, power] = await Promise.all([wrap(rf.system()), wrap(rf.thermal()), wrap(rf.power())]);
      out.rf = { system: sys, thermal, power };
    } else out.rf = { system: await wrap(rf.system()) };
  }
  const rfComplete = out.rf?.system.ok && out.rf.thermal?.ok && out.rf.power?.ok;
  if (sensors && cfg.useIpmi && !rfComplete) { // ipmi seul, ou repli du mode hybride
    const ip = createIpmi(cfg, ctx, { signal });
    const [sdr, power] = await Promise.all([wrap(ip.sdr()), wrap(ip.powerStatus())]);
    out.ipmi = { sdr, power };
  }
  return out;
}

/**
 * Ce qu'un SNMP partiel (Supermicro) ne donne pas : consommation, alimentations, état d'alimentation, santé.
 * Relu à `pollingIntervalSec`. En cas d'échec, les dernières valeurs connues sont gardées (rien de thermique ici).
 */
async function fetchExtra(cfg, ctx, signal, st, fast) {
  const errors = []; let system; let power; let powerState;
  let livePower = null; // état d'alimentation lu à l'instant, jamais repris du cache
  if (cfg.useRedfish) {
    const rf = redfish(cfg, ctx, st, signal);
    const [sys, pw] = await Promise.all([fast.rf?.system ?? wrap(rf.system()), wrap(rf.power())]);
    if (sys.ok) { system = sys.v; livePower = normSystem(sys.v).powerState; } else errors.push({ section: 'redfish:system', code: sys.code });
    if (pw.ok) power = normPower(pw.v); else errors.push({ section: 'redfish:power', code: pw.code });
  }
  if (cfg.useIpmi && (!system || !power)) {
    const ip = createIpmi(cfg, ctx, { signal });
    const [sdr, state] = await Promise.all([power ? null : wrap(ip.sdr()), system ? null : wrap(ip.powerStatus())]);
    if (sdr?.ok) power = { watts: sdr.v.watts, psus: sdr.v.psus }; else if (sdr) errors.push({ section: 'ipmi:sdr', code: sdr.code });
    if (state?.ok) { powerState = state.v; livePower = state.v; } else if (state) errors.push({ section: 'ipmi:power', code: state.code });
  }
  // Le repli IPMI a fourni la donnée : l'échec Redfish correspondant reste signalé (mode dégradé).
  return { system: system ?? st.extra?.system, power: power ?? st.extra?.power, powerState: powerState ?? (system ? undefined : st.extra?.powerState), livePower, errors };
}

/** Firmware (et identité FRU en IPMI), à la cadence « identité ». */
async function fetchIdentity(cfg, ctx, signal, st, fast) {
  const system = fast.rf?.system;
  const manager = cfg.useRedfish && system?.ok ? await wrap(redfish(cfg, ctx, st, signal).manager()) : null;
  const ipmi = cfg.useIpmi && !manager?.ok ? await wrap(createIpmi(cfg, ctx, { signal }).identity()) : null;
  return {
    system: val(system) ?? st.id.system,
    manager: val(manager) ?? st.id.manager,
    ipmiIdentity: val(ipmi) ?? st.id.ipmiIdentity,
    error: cfg.useRedfish && system && !system.ok ? system.code : null,
    ok: Boolean(system?.ok || ipmi?.ok),
  };
}

async function fetchSlow(cfg, ctx, st, redfishUp) {
  const out = { at: Date.now() }; // pas de signal : cette lecture survit au tick qui l'a lancée
  if (cfg.useRedfish && redfishUp) {
    const rf = redfish(cfg, ctx, st);
    const [storage, memory, sel] = await Promise.all([wrap(rf.storage()), wrap(rf.memory()), wrap(rf.sel(30))]);
    Object.assign(out, { storage, memory, sel });
  }
  if (cfg.useIpmi && !out.sel?.ok) out.ipmiSel = await wrap(createIpmi(cfg, ctx).sel(30));
  return out;
}

/** Lance la lecture lente en arrière-plan (une seule à la fois) pour ne pas retarder les capteurs. */
function refreshSlow(cfg, ctx, st, redfishUp) {
  if (st.slowRunning) return;
  const { gen } = st;
  const p = fetchSlow(cfg, ctx, st, redfishUp)
    .then((slow) => { if (st.gen === gen) st.slow = slow; })
    .catch((e) => ctx.logger?.warn?.({ err: e.code ?? 'error' }, 'server-oob: inventaire non lu'))
    .finally(() => { if (st.slowRunning === p) st.slowRunning = null; });
  st.slowRunning = p;
}

const worst = (hs) => (hs.includes('Critical') ? 'Critical' : hs.includes('Warning') ? 'Warning' : hs.includes('OK') ? 'OK' : null);

const anyOk = (fast) => Boolean(fast?.snmp?.ok || Object.values(fast?.rf ?? {}).some((r) => r.ok) || Object.values(fast?.ipmi ?? {}).some((r) => r.ok));

/** Construit le snapshot normalisé (pure, exportée pour les tests). */
export function buildSnapshot({ fast, slow, id = {}, fan, cfg, now }) {
  const rf = fast.rf; const ip = fast.ipmi;
  const snmp = val(fast.snmp);
  const extra = snmp?.partial ? fast.extra : undefined;
  const unavailable = [
    ...(fast.snmp && !fast.snmp.ok ? [{ section: 'snmp', code: fast.snmp.code }] : []),
    ...(snmp && !extra && id.error && !rf?.system ? [{ section: 'redfish:system', code: id.error }] : []),
    ...(extra?.errors ?? []),
    ...Object.entries(rf ?? {}).filter(([, r]) => !r.ok).map(([section, r]) => ({ section: `redfish:${section}`, code: r.code })),
    ...Object.entries(ip ?? {}).filter(([, r]) => !r.ok).map(([section, r]) => ({ section: `ipmi:${section}`, code: r.code })),
  ];
  // Identité et LED peuvent venir d'une lecture précédente (SNMP) ; les capteurs, jamais (le fail-safe s'y fie).
  const system = val(rf?.system) ?? (snmp ? extra?.system ?? id.system : undefined);
  const sys = system ? normSystem(system, id.manager) : null;
  const idIpmi = id.ipmiIdentity ?? {};
  const sdr = val(ip?.sdr);
  const thermal = snmp?.thermal ?? (val(rf?.thermal) ? normThermal(val(rf.thermal)) : { temps: sdr?.temps ?? [], fans: sdr?.fans ?? [] });
  const power = snmp?.power ?? extra?.power ?? (val(rf?.power) ? normPower(val(rf.power)) : { watts: sdr?.watts ?? null, psus: sdr?.psus ?? [] });
  const inventory = val(slow?.storage) ? normStorage(val(slow.storage)) : { controllers: [], drives: [] };
  const memory = val(slow?.memory) ? normMemory(val(slow.memory)) : [];
  const sel = val(slow?.sel) ? normSel(val(slow.sel)) : val(slow?.ipmiSel) ? val(slow.ipmiSel).slice(0, 30) : (slow ? [] : null);

  const identity = {
    model: sys?.model ?? idIpmi.model ?? null, serviceTag: sys?.serviceTag ?? idIpmi.serviceTag ?? null, serial: sys?.serial ?? idIpmi.serial ?? null,
    biosVersion: sys?.biosVersion ?? null, bmcFirmware: sys?.bmcFirmware ?? idIpmi.bmcFirmware ?? null, vendor: cfg.vendor,
  };
  const powerState = snmp?.powerState ?? extra?.powerState ?? sys?.powerState ?? val(ip?.power) ?? null;
  const componentHealth = worst([...thermal.temps.map((t) => t.health), ...thermal.fans.map((f) => f.health), ...power.psus.map((p) => p.health), ...inventory.drives.map((d) => d.health), ...memory.map((m) => m.health)].filter(Boolean));
  const health = (snmp && !snmp.partial ? snmp.health : sys?.health) ?? componentHealth;

  const inlet = thermal.temps.find((t) => t.kind === 'inlet')?.celsius ?? null;
  const exhaust = thermal.temps.find((t) => t.kind === 'exhaust')?.celsius ?? null;
  const cpus = thermal.temps.filter((t) => t.kind === 'cpu');
  const rpms = thermal.fans.map((f) => f.rpm).filter((n) => typeof n === 'number');
  const safety = maxSafetyTemp({ temps: thermal.temps });

  const alerts = [];
  if (health === 'Critical' || health === 'Warning') alerts.push({ kind: 'health', severity: health === 'Critical' ? 'critical' : 'warning' });
  for (const p of power.psus) if (p.health && p.health !== 'OK') alerts.push({ kind: 'psu', id: p.name, severity: p.health === 'Critical' ? 'critical' : 'warning' });
  for (const f of thermal.fans) if (f.health && f.health !== 'OK') alerts.push({ kind: 'fan', id: f.name, severity: f.health === 'Critical' ? 'critical' : 'warning' });
  if (safety && safety.celsius >= cfg.maxTempC) alerts.push({ kind: 'overtemp', id: safety.sensor, severity: 'critical', celsius: safety.celsius });
  if (fan.latched) alerts.push({ kind: 'failsafe-latched', severity: 'warning' });
  if (fan.pending) alerts.push({ kind: 'failsafe-pending', severity: 'critical' });

  const reachable = anyOk(fast);
  return {
    ts: new Date(now).toISOString(), status: !reachable ? 'down' : alerts.length || unavailable.length ? 'degraded' : 'ok',
    identity, powerState, health, ledOn: sys?.ledOn ?? null,
    temps: thermal.temps, fans: thermal.fans,
    power: { ...power, volts: sdr?.volts ?? [] },
    storage: inventory, memory, sel,
    totals: { watts: power.watts, inletC: inlet, exhaustC: exhaust, maxCpuC: cpus.length ? Math.max(...cpus.map((t) => t.celsius)) : null, maxTempC: safety?.celsius ?? null, avgRpm: avg(rpms) },
    fanControl: { mode: fan.mode, percent: fan.pct, latched: fan.latched, pending: fan.pending, supported: cfg.useIpmi && (cfg.vendor === 'dell-idrac' || cfg.vendor === 'supermicro-ipmi'), enabled: cfg.manualEnabled, thresholdC: cfg.maxTempC },
    alerts, unavailable,
  };
}

/** Compare deux snapshots et émet les événements de transition. */
export function transitions(prev, snap, ctx, instance, st, cfg) {
  const emit = (type, payload, severity) => ctx.events.emit(type, payload, { instanceId: instance.id, severity, persist: true });
  if (prev?.powerState && snap.powerState && prev.powerState !== snap.powerState) emit('server-oob.power-changed', { from: prev.powerState, to: snap.powerState }, 'info');
  if (prev?.health && snap.health && prev.health !== snap.health) emit('server-oob.health-changed', { from: prev.health, to: snap.health }, snap.health === 'Critical' ? 'critical' : snap.health === 'Warning' ? 'warning' : 'info');
  const faulty = new Set(snap.alerts.filter((a) => a.kind === 'psu').map((a) => a.id));
  for (const a of snap.alerts.filter((x) => x.kind === 'psu')) if (!st.faultPsu.has(a.id)) emit('server-oob.psu-fault', { psu: a.id }, a.severity);
  st.faultPsu = faulty;
  const t = snap.totals.maxTempC;
  if (t !== null) {
    if (!st.hot && t >= cfg.maxTempC) { st.hot = true; ctx.events.emit('server-oob.thermal-warning', { tempC: t, thresholdC: cfg.maxTempC }, { instanceId: instance.id, severity: 'warning', persist: true }); }
    else if (st.hot && t < cfg.maxTempC - HOT_HYSTERESIS_C) st.hot = false;
  }
}

const clampSec = (v, d) => Math.min(Math.max(Number(v) || d, 5), 3600);

/** Intervalle (s) entre deux collectes : celui de SNMP s'il est actif, sinon `pollingIntervalSec`. */
export function cadenceSec(config, st) {
  const poll = clampSec(config?.pollingIntervalSec, 15);
  if (config?.snmpEnabled !== true || !SNMP_VENDORS.includes(config.vendor || 'dell-idrac')) return poll;
  const snmp = clampSec(config.snmpIntervalSec, 15);
  return st.snmpFailed ? Math.max(snmp, Math.min(poll, SNMP_FALLBACK_MAX_SEC)) : snmp;
}

/**
 * Collecte une instance. Une cible injoignable est un *résultat* ({status:'down'}), jamais une exception.
 * Le scheduler tourne à un tick fixe (5 s) ; on saute les ticks trop rapprochés (voir cadenceSec).
 */
export async function collect(instance, ctx, { signal, force = false } = {}) {
  const st = stateOf(instance.id);
  const every = cadenceSec(instance.config, st) * 1000;
  const now = Date.now();
  // Un mode manuel (ou un retour auto en attente) est surveillé à CHAQUE tick, même entre deux collectes.
  if (!force && st.lastAt && now - st.lastAt < every - 1000 && st.fan.mode !== 'manual' && !st.fan.pending) return { status: st.snapshot?.status ?? 'unknown', skipped: true };
  if (st.running) return st.running; // une seule collecte simultanée par instance
  st.running = run(instance, ctx, signal, st, now, force).finally(() => { st.running = null; });
  return st.running;
}

/** Les caches (identité, inventaire, chemins Redfish) ne valent que pour la cible qui les a produits. */
function retarget(st, cfg) {
  const target = [cfg.host, cfg.httpsPort, cfg.username, cfg.vendor, cfg.protocol, Boolean(cfg.snmp)].join('|');
  if (st.target && st.target !== target) Object.assign(st, { ids: {}, id: { at: 0 }, slow: null, slowRunning: null, extra: null, gen: st.gen + 1, snmpFailed: false, selCache: null });
  st.target = target;
}

async function run(instance, ctx, signal, st, now, force) {
  st.lastAt = now;
  await loadFan(ctx, instance.id);
  let cfg; let fast = null; let code; let idDue = false; let idEvery = IDENTITY_MS;
  try {
    cfg = normConfig(instance.config);
    retarget(st, cfg);
    const snmp = cfg.snmp ? await wrap(fetchSnmp(cfg, ctx)) : null;
    st.snmpFailed = Boolean(snmp && !snmp.ok);
    idEvery = cfg.snmp ? IDENTITY_SNMP_MS : IDENTITY_MS;
    idDue = force || !st.id.at || now - st.id.at >= idEvery;
    fast = await fetchFast(cfg, ctx, signal, st, { sensors: !snmp?.ok, system: idDue });
    if (snmp) fast.snmp = snmp;
    if (snmp?.ok && snmp.v.partial) {
      const idle = Boolean(snmp.v.idle);
      // Relu aussi quand SNMP contredit l'état connu : extinction ou démarrage depuis la dernière lecture.
      if (force || !st.extra || idle !== (st.extra.livePower === 'Off') || now - st.extra.at >= cfg.pollSec * 1000 - 1000) st.extra = { ...(await fetchExtra(cfg, ctx, signal, st, fast)), at: now };
      fast.extra = st.extra;
      if (idle && st.extra.livePower !== 'Off') { // capteurs à 0 sans extinction confirmée : SNMP inexploitable
        st.snmpFailed = true;
        Object.assign(fast, await fetchFast(cfg, ctx, signal, st, { sensors: true, system: true }), { snmp: { ok: false, code: 'SNMP_ERROR' } });
      }
    }
  } catch (e) { code = e.code ?? 'error'; }
  const reachable = anyOk(fast);

  if (!reachable) {
    code ??= Object.values(fast?.rf ?? {}).find((r) => !r.ok)?.code ?? Object.values(fast?.ipmi ?? {}).find((r) => !r.ok)?.code ?? fast?.snmp?.code ?? 'CONNECT';
    st.failures += 1;
    const status = st.failures >= FAIL_BEFORE_DOWN ? 'down' : 'degraded';
    st.snapshot = { ...(st.snapshot ?? {}), ts: new Date(now).toISOString(), status, error: code };
    if (cfg) await enforceFailsafe(null, cfg, ctx, instance, { signal }); // aveugle : pas de manuel
    if (st.snapshot) st.snapshot.fanControl = { ...(st.snapshot.fanControl ?? {}), mode: st.fan.mode, percent: st.fan.pct, latched: st.fan.latched, pending: st.fan.pending };
    ctx.events.emit('server-oob.metrics', { status, error: code, ts: st.snapshot.ts }, { instanceId: instance.id, severity: 'info' });
    if (status === 'down' && st.prevStatus !== 'down') ctx.events.emit('server-oob.down', { error: code }, { instanceId: instance.id, severity: 'warning', persist: true });
    st.prevStatus = status;
    return { status };
  }

  st.failures = 0;
  if (idDue) {
    const next = await fetchIdentity(cfg, ctx, signal, st, fast);
    st.id = { ...next, at: next.ok ? now : now - idEvery + IDENTITY_RETRY_MS };
  }
  if (!st.slow || now - st.slow.at >= Math.max(SLOW_MS, cfg.pollSec * 1000)) refreshSlow(cfg, ctx, st, Boolean(fast.rf?.system.ok || (fast.snmp?.ok && st.id.system)));
  if (force && st.slowRunning) await st.slowRunning; // actualisation demandée : on rend un instantané complet
  const { slow, id } = st;
  let snapshot = buildSnapshot({ fast, slow, id, fan: st.fan, cfg, now });
  // Fail-safe AVANT les transitions/événements : c'est l'action la plus urgente du tick.
  if (await enforceFailsafe(snapshot, cfg, ctx, instance, { signal })) snapshot = buildSnapshot({ fast, slow, id, fan: st.fan, cfg, now });
  else if (st.fan.mode !== 'manual') st.blind = 0;
  if (st.snapshot?.identity) transitions(st.snapshot, snapshot, ctx, instance, st, cfg);
  if (st.prevStatus === 'down') ctx.events.emit('server-oob.recovered', {}, { instanceId: instance.id, severity: 'info', persist: true });
  st.prevStatus = snapshot.status;
  st.snapshot = snapshot;

  const sample = { ts: snapshot.ts, watts: snapshot.totals.watts, inlet: snapshot.totals.inletC, exhaust: snapshot.totals.exhaustC, maxCpu: snapshot.totals.maxCpuC, avgRpm: snapshot.totals.avgRpm, health: snapshot.health, power: snapshot.powerState };
  pushSample(instance.id, sample);
  await persistSnapshot(ctx, instance.id, snapshot, sample);
  ctx.events.emit('server-oob.metrics', {
    status: snapshot.status, ts: snapshot.ts, powerState: snapshot.powerState, health: snapshot.health, totals: snapshot.totals,
    fanControl: snapshot.fanControl, alerts: snapshot.alerts,
  }, { instanceId: instance.id, severity: 'info' });
  return { status: snapshot.status };
}

/** SEL à la demande (route UI / MCP) : met en cache 10 s dans l'état. */
export async function liveSel(instance, ctx, { signal } = {}) {
  const st = stateOf(instance.id);
  if (st.selCache && Date.now() - st.selCache.at < 10_000) return st.selCache.v;
  const cfg = normConfig(instance.config);
  let v = null; let err;
  if (cfg.useRedfish) { try { v = normSel(await createRedfish(cfg, ctx, { signal }).sel(30)); } catch (e) { err = e; } }
  if (!v && cfg.useIpmi) { try { v = (await createIpmi(cfg, ctx, { signal }).sel(30)).slice(0, 30); } catch (e) { err = e; } }
  if (!v) throw err;
  st.selCache = { at: Date.now(), v };
  return v;
}
