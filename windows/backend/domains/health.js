// Santé matérielle (disques physiques) et certificats du magasin machine. Lecture seule.
export const fn = 'Get-OlogicHardwareHealth';
export const everyMs = 6 * 60 * 60_000;
export const timeoutMs = 90_000;
export const severity = 'warning';
/** Deux familles d'alertes : la clé d'un problème est `disk:<id>` ou `cert:<empreinte>`. */
export const events = (key) => (key.startsWith('disk:')
  ? ['windows.physicaldisk.unhealthy', 'windows.physicaldisk.recovered']
  : ['windows.certificate.expiring', 'windows.certificate.recovered']);
export const entityId = (key) => key.slice(key.indexOf(':') + 1);
const DEFAULT_DAYS = 30;

const text = (v, max = 256) => (v === null || v === undefined ? null : String(v).slice(0, max));
const num = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const list = (v) => (v === null || v === undefined ? [] : [].concat(v));

export function parse(json) {
  return {
    disks: json?.Disks ? list(json.Disks).slice(0, 100).map((d) => ({
      id: text(d.Id, 64), name: text(d.Name), media: text(d.Media, 32), health: text(d.Health, 32), sizeGb: num(d.SizeGb),
      wearPct: num(d.Wear), temperatureC: num(d.Temperature), readErrors: num(d.ReadErrors), writeErrors: num(d.WriteErrors),
    })) : null,
    certificates: json?.Certificates ? list(json.Certificates).filter((c) => Number.isFinite(Date.parse(c?.NotAfter))).slice(0, 500)
      .map((c) => ({ thumbprint: text(c.Thumbprint, 64), subject: text(c.Subject), issuer: text(c.Issuer), notAfter: new Date(c.NotAfter).toISOString() }))
      .sort((a, b) => a.notAfter.localeCompare(b.notAfter)) : null,
  };
}

export const daysLeft = (notAfter, now = Date.now()) => Math.floor((Date.parse(notAfter) - now) / 86_400_000);

export async function problems(data, { ctx, id, now = Date.now() }) {
  const out = new Map();
  for (const d of data.disks ?? []) if (d.health && d.health !== 'Healthy') out.set(`disk:${d.id}`, { disk: d.name ?? d.id, health: d.health });
  const limit = (await Promise.resolve(ctx.getInstanceAlertThreshold?.(id, 'windows.certificate.expiring')).catch(() => null)) ?? DEFAULT_DAYS;
  for (const c of data.certificates ?? []) {
    const days = daysLeft(c.notAfter, now);
    if (days < limit) out.set(`cert:${c.thumbprint}`, { commonName: c.subject, days });
  }
  return out;
}

export const unknown = (data, key) => (key.startsWith('disk:') ? !data.disks : !data.certificates);
