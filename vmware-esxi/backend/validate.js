// Listes blanches : tout ce qui part vers vSphere ou un shell passe par ici.
import { VmwError } from './soap.js';

export const POWER = ['start', 'shutdown', 'reboot', 'stop', 'reset', 'suspend'];
/** Identifiant d'API → valeur « guestOS » d'un fichier .vmx. */
export const GUEST_OS = {
  otherGuest64: 'other-64', otherLinux64Guest: 'otherlinux-64', other5xLinux64Guest: 'other5xlinux-64', ubuntu64Guest: 'ubuntu-64',
  debian11_64Guest: 'debian11-64', debian12_64Guest: 'debian12-64', rhel8_64Guest: 'rhel8-64', rhel9_64Guest: 'rhel9-64', centos7_64Guest: 'centos7-64',
  windows9_64Guest: 'windows9-64', windows11_64Guest: 'windows11-64', windows9Server64Guest: 'windows9srv-64',
  windows2019srv_64Guest: 'windows2019srv-64', windows2019srvNext_64Guest: 'windows2019srvnext-64', freebsd13_64Guest: 'freebsd13-64', otherGuest: 'other',
};
export const GUEST_IDS = Object.keys(GUEST_OS);
export const ADAPTERS = { vmxnet3: 'VirtualVmxnet3', e1000e: 'VirtualE1000e', e1000: 'VirtualE1000' };
export const SCSI = { pvscsi: 'ParaVirtualSCSIController', lsisas: 'VirtualLsiLogicSASController', lsi: 'VirtualLsiLogicController' };
export const DISK_MODES = ['thin', 'thick', 'eagerThick'];

const bad = () => { throw new VmwError('invalid_input'); };
const match = (re) => (v) => (typeof v === 'string' && re.test(v) ? v : bad());

export const ref = match(/^[A-Za-z0-9_.-]{1,80}$/);
/** Nom de VM, de datastore ou de fichier de base : pas de séparateur de chemin ni de caractère de contrôle. */
export const vmName = (v) => (typeof v === 'string' && /^[^\x00-\x1f/\\%[\]"'`$]{1,80}$/.test(v) && v === v.trim() && !v.startsWith('.') && !v.startsWith('-') ? v : bad());
export const netName = match(/^[A-Za-z0-9_][A-Za-z0-9 _.()-]{0,79}$/);
export const vswitchName = match(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/);
export const nicDevice = match(/^vmnic\d{1,3}$/);
export const serviceKey = match(/^[A-Za-z0-9_.-]{1,64}$/);
export const ntpServer = match(/^(?!-)[A-Za-z0-9.:-]{1,253}$/);
export const isoName = match(/^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,127}\.iso$/i);
export const snapName = (v) => (typeof v === 'string' && /^[^\x00-\x1f]{1,80}$/.test(v) && v.trim() ? v : bad());
export const text = (v, max = 1000) => (v === undefined || v === null ? '' : typeof v === 'string' && v.length <= max ? v : bad());
export const oneOf = (v, list) => (list.includes(v) ? v : bad());
export const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : bad());

/** « [datastore] dossier/fichier.iso » → { datastore, path }. */
export function datastorePath(v, ext = 'iso') {
  const m = typeof v === 'string' && v.length <= 400 && /^\[([^\]\x00-\x1f/\\]{1,80})\] ([^\x00-\x1f\\[\]]{1,300})$/.exec(v);
  if (!m || m[2].startsWith('/') || m[2].split('/').some((s) => s === '..' || s === '.') || !m[2].toLowerCase().endsWith(`.${ext}`)) bad();
  return { datastore: m[1], path: m[2] };
}
