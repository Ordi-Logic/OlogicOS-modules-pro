// Catalogue FERMÉ des corrections : (module source, type de constat) → outil et arguments validés.
// Une source ne peut jamais désigner l'outil à exécuter ni ajouter un argument.
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const ZONE = /^(?=.{1,253}$)[A-Za-z0-9.-]+$/;
/** Valeur cible par réglage : le Bouclier la choisit, jamais la source. */
const TLS_TARGET = { ssl: 'full', always_use_https: 'on', min_tls_version: '1.2' };

export const FIXES = {
  'linux-host-monitor:updates.security': { tool: 'linux_host_monitor_apply_security_updates', effect: 'linux-updates', args: () => ({ confirm: true }) },
  'windows:updates.security': { tool: 'windows_install_updates', effect: 'windows-updates', args: () => ({ autoReboot: false }) },
  'opnsense:cert.expiring': { tool: 'opnsense_acme_renew_certificate', effect: 'cert-renew', args: (f) => (UUID.test(f.ref.uuid ?? '') ? { certificateUuid: f.ref.uuid } : null) },
  'opnsense:firewall.open-inbound': { tool: 'opnsense_toggle_firewall_rule', effect: 'rule-disable', args: (f) => (UUID.test(f.ref.uuid ?? '') ? { uuid: f.ref.uuid, enabled: false } : null) },
  'opnsense:nat.port-forward': { tool: 'opnsense_toggle_port_forward', effect: 'nat-disable', args: (f) => (UUID.test(f.ref.uuid ?? '') ? { uuid: f.ref.uuid, enabled: false } : null) },
  'cloudflare:tls.weak': {
    tool: 'cloudflare_set_zone_setting', effect: 'tls-harden',
    args: (f) => (ZONE.test(f.ref.zone ?? '') && Object.hasOwn(TLS_TARGET, f.ref.setting) ? { zone: f.ref.zone, setting: f.ref.setting, value: TLS_TARGET[f.ref.setting] } : null),
  },
};

/** Plan de correction d'un constat, ou null (mode guidé). */
export function fixFor(finding) {
  const key = `${finding.moduleId}:${finding.kind}`;
  if (!Object.hasOwn(FIXES, key)) return null;
  const fix = FIXES[key];
  const args = fix.args(finding);
  return args ? { tool: fix.tool, effect: fix.effect, args: { ...args, instanceId: finding.instanceId } } : null;
}
