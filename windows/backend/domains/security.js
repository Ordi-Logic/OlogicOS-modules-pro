// Posture de sécurité : Defender, pare-feu, BitLocker, administrateurs locaux, échecs de connexion. Lecture seule.
export const fn = 'Get-OlogicSecurityPosture';
export const everyMs = 60 * 60_000;
export const timeoutMs = 90_000;
export const events = ['windows.security.degraded', 'windows.security.recovered'];
export const severity = 'warning';
const MAX_SIGNATURE_AGE_DAYS = 7;

const text = (v, max = 128) => (v === null || v === undefined ? null : String(v).slice(0, max));
const num = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const list = (v) => (v === null || v === undefined ? [] : [].concat(v));
const counts = (v) => list(v).slice(0, 5).map((x) => ({ name: text(x?.Name) ?? '—', count: num(x?.Count) ?? 0 }));

/** `null` = contrôle illisible sur cet hôte (module absent, droits) : jamais interprété comme « désactivé ». */
export function parse(json) {
  const d = json?.Defender; const l = json?.Logons;
  return {
    defender: d ? { enabled: d.Enabled === true, realTime: d.RealTime === true, signatureAgeDays: num(d.SignatureAgeDays), lastQuickScan: text(d.LastQuickScan, 40), lastFullScan: text(d.LastFullScan, 40) } : null,
    firewall: json?.Firewall ? list(json.Firewall).map((p) => ({ name: text(p.Name, 32), enabled: p.Enabled === true })) : null,
    bitlocker: json?.BitLocker ? list(json.BitLocker).map((v) => ({ mount: text(v.Mount, 64), type: text(v.Type, 32), protected: v.Protection === 'On' })) : null,
    admins: json?.Admins ? list(json.Admins).slice(0, 100).map((a) => ({ name: text(a.Name), source: text(a.Source, 32), type: text(a.Class, 32) })) : null,
    failedLogons: l ? { total: num(l.Total) ?? 0, capped: l.Capped === true, accounts: counts(l.Accounts), addresses: counts(l.Addresses) } : null,
  };
}

export function problems(data) {
  const out = new Map();
  const add = (check) => out.set(check, { check });
  if (data.defender && (!data.defender.enabled || !data.defender.realTime)) add('defender');
  if (data.defender && data.defender.signatureAgeDays > MAX_SIGNATURE_AGE_DAYS) add('defender-signatures');
  for (const p of data.firewall ?? []) if (!p.enabled) add(`firewall-${p.name}`);
  return out;
}

/** Contrôle illisible cette fois-ci : une alerte ouverte n'est pas levée. */
export const unknown = (data, key) => (key.startsWith('defender') ? !data.defender : !data.firewall);
