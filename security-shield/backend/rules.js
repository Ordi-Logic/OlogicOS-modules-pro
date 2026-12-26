// Règles pures : faits (déjà filtrés pour le lecteur) → constats, chemins d'attaque, score.
import { createHash } from 'node:crypto';

export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const WEIGHT = { critical: 25, high: 12, medium: 5, low: 2 };

/** Ports dont l'exposition mérite un constat : [gravité, nom]. */
export const RISKY_PORTS = {
  21: ['medium', 'FTP'], 23: ['high', 'Telnet'], 135: ['medium', 'RPC'], 139: ['medium', 'NetBIOS'], 445: ['medium', 'SMB'],
  1433: ['medium', 'SQL Server'], 2375: ['critical', 'Docker API'], 3306: ['medium', 'MySQL'], 3389: ['medium', 'RDP'],
  5432: ['medium', 'PostgreSQL'], 5900: ['high', 'VNC'], 6379: ['high', 'Redis'], 9200: ['high', 'Elasticsearch'], 27017: ['high', 'MongoDB'],
};

const RULES = {
  'updates.security': () => 'high',
  'updates.pending': () => 'low',
  'reboot.required': () => 'medium',
  'cert.expiring': (d) => (!Number.isFinite(d.daysLeft) || d.daysLeft > 30 ? null : d.daysLeft <= 7 ? 'high' : 'medium'),
  'firewall.open-inbound': (d) => (!d.port ? 'critical' : RISKY_PORTS[d.port] ? 'high' : 'low'),
  'nat.port-forward': (d) => (d.port === 0 ? 'critical' : d.port < 0 ? 'medium' : RISKY_PORTS[d.port] ? 'high' : 'low'),
  'tls.weak': (d) => (d.setting === 'ssl' && d.value === 'off' ? 'high' : 'medium'),
  'windows.defender-off': () => 'high',
  'windows.firewall-off': () => 'high',
  'windows.disk-unencrypted': () => 'medium',
  'host.untrusted': () => 'low',
};

const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);
const stable = (o) => JSON.stringify(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/** Fusionne les hôtes de toutes les sources par IP exacte ; sans IP, ils restent distincts. */
export function mergeHosts(sources) {
  const hosts = []; const byIp = new Map(); const byRef = new Map();
  for (const s of sources) {
    for (const h of s.facts?.hosts ?? []) {
      let target = h.ips.map((ip) => byIp.get(ip)).find(Boolean);
      if (!target) { target = { id: hash(`${s.instanceId}|${h.key}`), name: h.name || h.ips[0] || h.key, ips: new Set(), names: new Set() }; hosts.push(target); }
      for (const ip of h.ips) { target.ips.add(ip); byIp.set(ip, target); }
      if (h.name) target.names.add(h.name.toLowerCase());
      byRef.set(`${s.instanceId}|${h.key}`, target);
    }
  }
  return { hosts, byIp, byRef };
}

export function buildFindings(sources, merged = mergeHosts(sources)) {
  const out = new Map();
  const add = (s, kind, host, data, ref, severity, subject) => {
    // Identité stable : ne dépend ni des compteurs ni des jours restants, pour qu'un constat reste le même d'une collecte à l'autre.
    const id = hash([s.instanceId, kind, subject].join('|'));
    if (!out.has(id)) out.set(id, { id, kind, severity, moduleId: s.moduleId, instanceId: s.instanceId, source: s.name, hostId: host?.id ?? null, host: host?.name ?? null, data, ref, stale: s.ok === false });
  };
  for (const s of sources) {
    for (const w of s.facts?.weaknesses ?? []) {
      const severity = Object.hasOwn(RULES, w.kind) ? RULES[w.kind](w.data) : null;
      if (severity) add(s, w.kind, merged.byRef.get(`${s.instanceId}|${w.host}`), w.data, w.ref, severity, `${w.host}|${stable(w.ref)}`);
    }
    for (const h of s.facts?.hosts ?? []) {
      for (const p of h.ports) {
        const risk = Object.hasOwn(RISKY_PORTS, p.port) ? RISKY_PORTS[p.port] : null;
        if (risk) add(s, 'port.risky', merged.byRef.get(`${s.instanceId}|${h.key}`), { port: p.port, service: risk[1] }, {}, risk[0], `${h.key}|${p.port}`);
      }
    }
  }
  return [...out.values()].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/** Hôte désigné par une IP ou un nom EXACT ; plusieurs candidats = ambigu, donc aucun lien. */
function hostFor(merged, value) {
  const v = String(value ?? '').toLowerCase();
  if (!v) return null;
  if (merged.byIp.has(v)) return merged.byIp.get(v);
  const named = merged.hosts.filter((h) => h.names.has(v));
  return named.length === 1 ? named[0] : null;
}

/**
 * Chemins : point d'entrée → hôte → faiblesses de cet hôte.
 * `confirmed` = l'entrée est prouvée depuis Internet (règle WAN, ou service publié avec un enregistrement DNS public du même sous-domaine).
 */
export function buildPaths(sources, exposures, findings, merged = mergeHosts(sources)) {
  const dns = sources.flatMap((s) => (s.facts?.entries ?? []).filter((e) => e.type === 'dns'));
  const paths = new Map();
  const add = (host, entry, confirmed, own = []) => {
    if (!host) return;
    // Un autre port de la même machine n'a rien à voir avec cette entrée ; les faiblesses de la machine, si.
    const concerns = (f) => f.hostId === host.id && (f.kind !== 'port.risky' || !entry.port || f.data.port === entry.port);
    const weak = [...new Set([...own, ...findings.filter(concerns)])];
    const id = hash(`${host.id}|${entry.type}|${entry.label}|${entry.port ?? ''}`);
    if (paths.get(id)?.confirmed || (paths.has(id) && !confirmed)) return;
    const severity = SEVERITIES.find((x) => weak.some((f) => f.severity === x)) ?? null;
    paths.set(id, { id, entry, host: { id: host.id, name: host.name, ips: [...host.ips] }, confirmed, severity, findingIds: weak.map((f) => f.id) });
  };
  for (const s of sources) {
    for (const e of s.facts?.entries ?? []) {
      if (e.type !== 'wan-rule' || !e.ip) continue;
      // Cible qu'aucune source ne connaît : le chemin existe quand même, désigné par son IP.
      const host = hostFor(merged, e.ip) ?? { id: hash(`ip|${e.ip}`), name: e.ip, ips: new Set([e.ip]) };
      // La redirection ou la règle vit sur le pare-feu : son constat (et sa correction) accompagne le chemin.
      const own = findings.filter((f) => f.instanceId === s.instanceId && e.rule && f.ref?.uuid === e.rule);
      add(host, { type: e.nat ? 'nat' : 'wan-rule', label: s.name, port: e.port }, e.confirmed !== false, own);
    }
  }
  for (const x of exposures) {
    const sub = x.subdomain ? String(x.subdomain).toLowerCase() : null;
    const record = sub ? dns.find((d) => d.name.startsWith(`${sub}.`) && (!x.domain || d.name === `${sub}.${String(x.domain).toLowerCase()}`)) : null;
    add(hostFor(merged, x.host), { type: 'published', label: record?.name ?? sub ?? x.host, port: x.port ?? null }, !!record);
  }
  const rank = (p) => (p.severity ? SEVERITIES.indexOf(p.severity) : SEVERITIES.length);
  return [...paths.values()].sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || rank(a) - rank(b));
}

// ── Risques acceptés ───────────────────────────────────────────────────────────────────────
const hostKeys = (finding, merged) => {
  const h = merged.hosts.find((x) => x.id === finding.hostId);
  return { names: h ? [...h.names].sort() : [], ips: h ? [...h.ips].sort() : [] };
};

/** Règle qui accepte ce constat : ce port sur toutes les machines, ou ce constat sur cette machine seulement. */
export function acceptRule(finding, merged, scope) {
  const base = scope === 'port'
    ? { kind: finding.kind, port: finding.data.port, all: true }
    : { kind: finding.kind, port: finding.data.port ?? null, all: false, findingId: finding.id, ...hostKeys(finding, merged) };
  return { id: hash(stable(base)), severity: finding.severity, ...base };
}

/**
 * Première règle couvrant le constat, la plus précise d'abord. Un port se reconnaît au nom de la machine (deux sources = deux
 * identifiants), à l'IP seulement si un des deux côtés n'a pas de nom. Un constat devenu plus grave n'est plus couvert.
 */
export function matchAccept(finding, keys, rules) {
  const shared = (a = [], b = []) => a.some((x) => b.includes(x));
  const same = (r) => {
    if (r.kind !== finding.kind || SEVERITIES.indexOf(finding.severity) < SEVERITIES.indexOf(r.severity)) return false;
    if (finding.kind !== 'port.risky') return r.findingId === finding.id;
    if (r.port !== finding.data.port) return false;
    if (r.all) return true;
    if (r.names?.length && keys.names.length) return shared(r.names, keys.names);
    if (r.ips?.length && keys.ips.length) return shared(r.ips, keys.ips);
    return r.findingId === finding.id;
  };
  return rules.filter(same).sort((a, b) => Number(a.all) - Number(b.all))[0] ?? null;
}

/**
 * Sépare les constats actifs des constats acceptés. Un port accepté revient s'il est l'entrée d'un chemin confirmé depuis
 * Internet (`exposed`) : « normal sur le réseau interne » ne vaut pas pour une exposition publique.
 */
export function analyze(sources, exposures, rules) {
  const merged = mergeHosts(sources);
  const all = buildFindings(sources, merged);
  const entered = new Set(buildPaths(sources, exposures, all, merged).filter((p) => p.confirmed)
    // Règle WAN ou redirection sans port précis : tous les ports de la machine sont concernés.
    .filter((p) => p.entry.port || p.entry.type !== 'published').map((p) => `${p.host.id}|${p.entry.port ?? '*'}`));
  const findings = []; const accepted = [];
  for (const f of all) {
    const exposed = f.kind === 'port.risky' && (entered.has(`${f.hostId}|${f.data.port}`) || entered.has(`${f.hostId}|*`));
    const rule = exposed ? null : matchAccept(f, hostKeys(f, merged), rules);
    if (rule) accepted.push({ finding: f, rule });
    else findings.push(exposed ? { ...f, exposed } : f);
  }
  return { merged, findings, accepted, paths: buildPaths(sources, exposures, findings, merged) };
}

export const countBySeverity = (items) => Object.fromEntries(SEVERITIES.map((s) => [s, items.filter((f) => f.severity === s).length]));

/** 100 = rien à signaler. `null` = aucune donnée : jamais présenté comme « sans risque ». */
export function score(items, sourcesWithData) {
  if (!sourcesWithData) return null;
  return Math.max(0, 100 - items.reduce((n, f) => n + WEIGHT[f.severity], 0));
}
