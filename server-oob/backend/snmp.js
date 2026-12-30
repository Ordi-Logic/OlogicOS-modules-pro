// Capteurs d'un BMC par SNMP en lecture seule : iDRAC (IDRAC-MIB) ou Supermicro (ATEN-IPMI-MIB). Aucune socket ici : tout passe par ctx.connectors.snmp.
import { OobError } from './validate.js';
import { tempKind } from './redfish.js';

const BASE = '1.3.6.1.4.1.674.10892.5';
export const OIDS = {
  globalStatus: `${BASE}.2.1.0`,
  powerState: `${BASE}.2.4.0`,
  psuTable: `${BASE}.4.600.12.1`,
  amperageTable: `${BASE}.4.600.30.1`,
  fanTable: `${BASE}.4.700.12.1`,
  tempTable: `${BASE}.4.700.20.1`,
};
const SYSTEM_WATTS = 26; // amperageProbeType

const num = (v) => { const n = Number(v); return v === undefined || v === null || v === '' || !Number.isFinite(n) ? null : n; };
/** ObjectStatusEnum (santé globale, alimentations) : 3 ok, 4 nonCritical, 5/6 critical. */
const objectHealth = (v) => ({ 3: 'OK', 4: 'Warning', 5: 'Critical', 6: 'Critical' })[num(v)] ?? null;
/** StatusProbeEnum (sondes) : 3 ok, 4/7 non critique, 5/6/8/9/10 critique. */
const probeHealth = (v) => ({ 3: 'OK', 4: 'Warning', 5: 'Critical', 6: 'Critical', 7: 'Warning', 8: 'Critical', 9: 'Critical', 10: 'Critical' })[num(v)] ?? null;

export function snmpTarget(cfg) {
  const s = cfg.snmp;
  const base = { host: cfg.host, port: s.port, timeoutMs: 3000, retries: 1 };
  return s.version === 'v3' ? { ...base, version: '3', v3: s.v3 } : { ...base, version: '2c', community: s.community };
}

/** Lignes d'une table : `<table>.<colonne>.<index>` → [{ [colonne]: valeur }]. */
export function rows(varbinds, table) {
  const out = new Map();
  for (const { oid, value, error } of varbinds ?? []) {
    if (error || !oid.startsWith(`${table}.`)) continue;
    const [column, ...index] = oid.slice(table.length + 1).split('.');
    const key = index.join('.');
    if (!out.has(key)) out.set(key, {});
    out.get(key)[column] = value;
  }
  return [...out.values()];
}

/** Réponses brutes → même forme que normThermal / normPower (pure, testée sans réseau). */
export function parseSnmp({ scalars, temps, fans, amps, psus }) {
  const scalar = (oid) => scalars?.find((v) => v.oid === oid && !v.error)?.value;
  const t = rows(temps, OIDS.tempTable).filter((r) => num(r[6]) !== null).map((r) => {
    const name = String(r[8] ?? 'temp');
    return { name: name.replace(/\s*Temp(erature)?$/i, '').trim() || name, kind: tempKind(name), celsius: num(r[6]) / 10, critical: num(r[10]) === null ? null : num(r[10]) / 10, health: probeHealth(r[5]) };
  });
  if (!t.length) throw new OobError('SNMP_ERROR'); // sans température, la réponse n'est pas exploitable (autre agent que l'iDRAC ?)
  const f = rows(fans, OIDS.fanTable).map((r) => ({ name: String(r[8] ?? 'fan'), rpm: num(r[6]), pct: null, health: probeHealth(r[5]), state: 'Enabled' }));
  const system = rows(amps, OIDS.amperageTable).find((r) => num(r[7]) === SYSTEM_WATTS);
  const p = rows(psus, OIDS.psuTable).map((r, i) => ({
    name: String(r[8] ?? `PSU${i + 1}`), state: 'Enabled', health: objectHealth(r[5]),
    inputVolts: num(r[16]), outputWatts: null, capacityW: num(r[6]) === null ? null : Math.round(num(r[6]) / 10),
  }));
  return {
    powerState: ({ 3: 'Off', 4: 'On' })[num(scalar(OIDS.powerState))] ?? null,
    health: objectHealth(scalar(OIDS.globalStatus)),
    thermal: { temps: t, fans: f },
    power: { watts: num(system?.[6]), psus: p },
  };
}

// ATEN-IPMI-MIB : une seule table de capteurs. Les index changent selon la carte et le firmware : on se fie au nom.
const SMC = '1.3.6.1.4.1.21317.1.3.1';
export const SMC_OIDS = { reading: `${SMC}.2`, lnc: `${SMC}.5`, lc: `${SMC}.6`, unc: `${SMC}.8`, uc: `${SMC}.9`, name: `${SMC}.13` };

/**
 * Températures et ventilateurs seulement (`partial`) : la MIB ne donne ni watts, ni état d'alimentation, ni santé
 * globale, et le codage des blocs d'alimentation n'y est pas documenté.
 */
export function parseSupermicro(columns) {
  const maps = Object.fromEntries(Object.entries(SMC_OIDS).map(([key, base]) => [key, new Map((columns[key] ?? []).filter((v) => !v.error && v.oid.startsWith(`${base}.`)).map((v) => [v.oid.slice(base.length + 1), v.value]))]));
  const temps = []; const fans = [];
  let silentTemps = 0;
  for (const [index, raw] of maps.name) {
    const name = String(raw ?? '').trim();
    const value = num(maps.reading.get(index));
    if (name && value === 0 && /temp/i.test(name)) silentTemps += 1;
    if (!name || value === null || value <= 0) continue; // 0 : capteur non branché, ou serveur éteint
    const limit = (key) => { const n = num(maps[key].get(index)); return n !== null && n > 0 ? n : null; };
    const below = (key) => limit(key) !== null && value <= limit(key);
    const above = (key) => limit(key) !== null && value >= limit(key);
    if (/temp/i.test(name)) {
      temps.push({ name: name.replace(/\s*Temp(erature)?$/i, '') || name, kind: tempKind(name), celsius: value, critical: limit('uc'), health: above('uc') ? 'Critical' : above('unc') ? 'Warning' : 'OK' });
    } else if (/^FAN/i.test(name)) {
      const percent = value <= 100; // selon le firmware : tr/min ou %
      fans.push({ name, rpm: percent ? null : value, pct: percent ? value : null, health: below('lc') ? 'Critical' : below('lnc') ? 'Warning' : 'OK', state: 'Enabled' });
    }
  }
  // Table présente mais toutes les températures à 0 : `idle`, à confirmer par l'état d'alimentation (collect.js).
  if (!temps.length && !silentTemps) throw new OobError('SNMP_ERROR');
  return { partial: true, ...(temps.length ? {} : { idle: true }), powerState: null, health: null, thermal: { temps, fans }, power: null };
}

async function fetchSupermicro(target, c) {
  const names = await c.walk(target, SMC_OIDS.name, { maxResults: 500 }); // d'abord : une cible muette échoue en une requête
  const keys = ['reading', 'lnc', 'lc', 'unc', 'uc'];
  const values = await Promise.all(keys.map((k) => c.walk(target, SMC_OIDS[k], { maxResults: 500 })));
  return parseSupermicro({ name: names, ...Object.fromEntries(keys.map((k, i) => [k, values[i]])) });
}

export async function fetchSnmp(cfg, ctx) {
  const target = snmpTarget(cfg);
  const c = ctx.connectors.snmp;
  try {
    if (cfg.vendor === 'supermicro-ipmi') return await fetchSupermicro(target, c);
    const scalars = await c.get(target, [OIDS.globalStatus, OIDS.powerState]); // d'abord : une cible muette échoue en une requête
    const [temps, fans, amps, psus] = await Promise.all([OIDS.tempTable, OIDS.fanTable, OIDS.amperageTable, OIDS.psuTable].map((o) => c.walk(target, o, { maxResults: 2000 })));
    return parseSnmp({ scalars, temps, fans, amps, psus });
  } catch (e) { throw new OobError(e.code ?? 'SNMP_ERROR'); } // code seulement : jamais le message brut
}
