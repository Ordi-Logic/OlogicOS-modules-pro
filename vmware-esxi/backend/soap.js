// SOAP vSphere (vim25) : sérialisation et lecture XML. La forme des objets est la même dans les deux
// sens (attributs « @… », texte « #text ») : une structure lue peut donc être renvoyée telle quelle.
import { XMLParser } from 'fast-xml-parser';

export class VmwError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
// Les caractères de contrôle interdits en XML 1.0 sont retirés.
export const escapeXml = (v) => String(v).replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"']/g, (c) => ESC[c]);

const NAME = /^@?[A-Za-z_][A-Za-z0-9_.:-]*$/;

export function toXml(tag, value) {
  if (value === undefined || value === null) return '';
  if (!NAME.test(tag)) throw new VmwError('invalid_input');
  if (Array.isArray(value)) return value.map((v) => toXml(tag, v)).join('');
  if (typeof value !== 'object') return `<${tag}>${escapeXml(value)}</${tag}>`;
  let attrs = ''; let inner = '';
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined || v === null) continue;
    if (k === '#text') inner += escapeXml(v);
    else if (k.startsWith('@')) { if (!NAME.test(k)) throw new VmwError('invalid_input'); attrs += ` ${k.slice(1)}="${escapeXml(v)}"`; }
    else inner += toXml(k, v);
  }
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

export const envelope = (method, body) => '<?xml version="1.0" encoding="UTF-8"?>'
  + '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
  + `<soapenv:Body>${toXml(method, { '@xmlns': 'urn:vim25', ...body })}</soapenv:Body></soapenv:Envelope>`;

const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false,
  ignoreDeclaration: true, transformTagName: (n) => n.slice(n.indexOf(':') + 1),
});

// Fautes vSphere (nom sans suffixe « Fault ») → codes exposés. Le message du serveur n'est jamais repris.
const FAULTS = {
  InvalidLogin: 'AUTH', NotAuthenticated: 'NOT_AUTHENTICATED', NoPermission: 'FORBIDDEN', RestrictedVersion: 'RESTRICTED',
  ManagedObjectNotFound: 'NOT_FOUND', NotFound: 'NOT_FOUND', InvalidPowerState: 'invalid_power_state', InvalidState: 'invalid_state',
  ToolsUnavailable: 'tools_unavailable', DuplicateName: 'name_taken', AlreadyExists: 'name_taken', FileAlreadyExists: 'name_taken',
  InvalidArgument: 'invalid_request', InvalidRequest: 'invalid_request', InvalidName: 'invalid_request', InvalidVmConfig: 'invalid_request',
  NoDiskSpace: 'no_space', InsufficientResourcesFault: 'no_resources', ResourceInUse: 'in_use', TaskInProgress: 'busy',
  NotSupported: 'unsupported', Timedout: 'TIMEOUT', HostConfig: 'host_config_failed', PlatformConfig: 'host_config_failed',
};
export const faultCode = (name) => {
  const n = String(name ?? '').replace(/^.*:/, '');
  return FAULTS[n] ?? FAULTS[n.replace(/Fault$/, '')] ?? 'fault';
};

/** Réponse SOAP → contenu de `<méthode>Response` ; lève VmwError sur une faute. */
export function readResponse(method, xml, status) {
  let body;
  try { body = parser.parse(String(xml))?.Envelope?.Body; } catch { throw new VmwError('PROTOCOL', status); }
  if (body?.Fault) {
    const detail = body.Fault.detail ?? {};
    const [name, value] = Object.entries(detail).find(([k]) => !k.startsWith('@')) ?? [];
    throw new VmwError(faultCode(value?.['@xsi:type'] ?? name), status);
  }
  const res = body?.[`${method}Response`];
  if (res === undefined) throw new VmwError(status === 401 ? 'AUTH' : status === 403 ? 'FORBIDDEN' : 'PROTOCOL', status);
  return res || {};
}

// ── Lecture des valeurs ──────────────────────────────────────────────────────────────────────────
export const arr = (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]);
export const str = (v) => (v === undefined || v === null ? null : typeof v === 'object' ? (v['#text'] ?? null) : String(v));
export const num = (v) => { const s = str(v); if (s === null || s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
export const bool = (v) => str(v) === 'true';
export const xsiType = (v) => v?.['@xsi:type'] ?? null;
/** Éléments d'une valeur « ArrayOfX ». */
export const items = (v) => (v && typeof v === 'object' ? Object.entries(v).filter(([k]) => !k.startsWith('@')).flatMap(([, x]) => arr(x)) : []);
export const moref = (type, id) => ({ '@type': type, '#text': id });
