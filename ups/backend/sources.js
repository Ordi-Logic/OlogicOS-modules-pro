// Lecture d'un onduleur (NUT ou SNMP / UPS-MIB RFC 1628) → une forme unique. Aucune socket ici : tout passe par ctx.
const fail = (code) => Object.assign(new Error(code), { code });
const num = (v) => { const n = Number(v); return v === undefined || v === null || v === '' || !Number.isFinite(n) || n < 0 ? null : n; };
const text = (v) => (v ? String(v).replace(/[^\x20-\x7eÀ-ÿ]/g, ' ').trim().slice(0, 80) || null : null);

export function fromNut(vars) {
  const flags = String(vars['ups.status'] ?? '').split(/\s+/);
  if (!vars['ups.status']) throw fail('PROTOCOL');
  return {
    onBattery: flags.includes('OB') || flags.includes('FSD'),
    lowBattery: flags.includes('LB') || flags.includes('FSD'),
    replaceBattery: flags.includes('RB'),
    charge: num(vars['battery.charge']),
    runtimeSec: num(vars['battery.runtime']),
    load: num(vars['ups.load']),
    model: text([vars['device.mfr'] ?? vars['ups.mfr'], vars['device.model'] ?? vars['ups.model']].filter(Boolean).join(' ')),
  };
}

const MIB = '1.3.6.1.2.1.33.1';
export const OIDS = {
  manufacturer: `${MIB}.1.1.0`, model: `${MIB}.1.2.0`,
  batteryStatus: `${MIB}.2.1.0`, secondsOnBattery: `${MIB}.2.2.0`, minutes: `${MIB}.2.3.0`, charge: `${MIB}.2.4.0`,
  outputSource: `${MIB}.4.1.0`,
};
const LOAD_TABLE = `${MIB}.4.4.1.5`;
const ALARMS = `${MIB}.6.2.1.2`;
const ALARM_BATTERY_BAD = `${MIB}.6.3.1`;

export function fromSnmp(values, loads = [], alarms = []) {
  const source = num(values.outputSource);
  const status = num(values.batteryStatus);
  if (source === null && status === null) throw fail('SNMP_ERROR');
  const minutes = num(values.minutes);
  const percents = loads.map(num).filter((v) => v !== null);
  return {
    // outputSource 5 = batterie ; certaines cartes ne renseignent que secondsOnBattery.
    onBattery: source === 5 || (num(values.secondsOnBattery) ?? 0) > 0,
    lowBattery: status === 3 || status === 4,
    replaceBattery: alarms.some((a) => String(a).replace(/^\./, '') === ALARM_BATTERY_BAD),
    charge: num(values.charge),
    runtimeSec: minutes === null ? null : minutes * 60,
    load: percents.length ? Math.max(...percents) : null,
    model: text([values.manufacturer, values.model].filter(Boolean).join(' ')),
  };
}

export function snmpTarget(cfg) {
  const port = Number(cfg.port) || 161;
  return cfg.snmpVersion === 'v3'
    ? { host: cfg.host, port, version: '3', v3: { user: cfg.snmpV3User, level: cfg.snmpV3Level || 'authPriv', authKey: cfg.snmpV3AuthKey, privKey: cfg.snmpV3PrivKey } }
    : { host: cfg.host, port, version: '2c', community: cfg.snmpCommunity };
}

export async function readUps(cfg, ctx, { signal } = {}) {
  if (cfg.source === 'snmp') {
    const snmp = ctx.connectors.snmp;
    const target = snmpTarget(cfg);
    const names = Object.keys(OIDS);
    const vbs = await snmp.get(target, names.map((n) => OIDS[n]));
    const values = Object.fromEntries(names.map((n, i) => [n, vbs[i]?.error ? null : vbs[i]?.value]));
    const column = async (oid) => (await snmp.walk(target, oid, { maxResults: 32 }).catch(() => [])).map((v) => v.value);
    return fromSnmp(values, await column(LOAD_TABLE), await column(ALARMS));
  }
  const target = { host: cfg.host, port: Number(cfg.port) || 3493, signal };
  let name = cfg.upsName;
  if (!name) {
    const [first] = await ctx.connectors.nut.listUps(target);
    if (!first) throw fail('NOT_FOUND');
    name = first.name;
  }
  return fromNut(await ctx.connectors.nut.listVars(target, name));
}
