// Session vSphere : tout passe par ctx.connectors.rest. ESXi limite le nombre de sessions ouvertes,
// le cookie est donc réutilisé par instance, et abandonné dès que la cible ou l'identifiant change.
import { createHash } from 'node:crypto';
import { envelope, readResponse, VmwError, str, moref } from './soap.js';

const HOST = /^(?!-)[A-Za-z0-9.-]{1,253}$/;
const IPV6 = /^[0-9a-fA-F:]{2,45}$/;
const USER = /^[^\x00-\x1f]{1,128}$/;
const sessions = new Map(); // instanceId → { key, cookie, content, pending, logout }

export function originOf(cfg) {
  const host = typeof cfg.host === 'string' ? cfg.host.trim() : '';
  const port = cfg.port === undefined || cfg.port === '' ? 443 : Number(cfg.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new VmwError('invalid_target');
  if (HOST.test(host)) return `https://${host}:${port}`;
  if (IPV6.test(host)) return `https://[${host}]:${port}`;
  throw new VmwError('invalid_target');
}

async function post(ctx, target, method, body, { cookie, signal, timeoutMs }) {
  if (signal?.aborted) throw new VmwError('TIMEOUT');
  let res;
  try {
    res = await ctx.connectors.rest.request({
      url: `${target.origin}/sdk`, method: 'POST', body: envelope(method, body), responseType: 'text',
      headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: '"urn:vim25/6.7"', ...(cookie ? { cookie } : {}) },
      insecure: target.insecure, timeoutMs, maxBytes: 16 * 1024 * 1024,
    });
  } catch (e) {
    throw new VmwError(e.code ?? 'CONNECT'); // code du connecteur, jamais le message brut
  }
  return { res, data: readResponse(method, res.body, res.status) };
}

async function login(ctx, target, cfg, opts) {
  const si = await post(ctx, target, 'RetrieveServiceContent', { _this: moref('ServiceInstance', 'ServiceInstance') }, opts);
  const content = si.data.returnval;
  if (!content?.sessionManager) throw new VmwError('PROTOCOL');
  const r = await post(ctx, target, 'Login', { _this: content.sessionManager, userName: cfg.username, password: cfg.password }, opts);
  const cookie = [r.res.headers['set-cookie'] ?? si.res.headers['set-cookie']].flat()
    .map((c) => String(c ?? '').split(';')[0]).find((c) => c.startsWith('vmware_soap_session='));
  if (!cookie) throw new VmwError('PROTOCOL');
  return { cookie, content };
}

const logoutOf = (ctx, target, s) => post(ctx, target, 'Logout', { _this: s.content.sessionManager }, { cookie: s.cookie, timeoutMs: 5000 }).catch(() => undefined);

/**
 * Client lié à une configuration d'instance. `temporary` : session propre, à fermer avec `close()`
 * (test de connexion d'un formulaire non enregistré).
 */
export async function createClient(cfg, ctx, { instanceId, signal, timeoutMs = 20_000, temporary = false } = {}) {
  const target = { origin: originOf(cfg), insecure: cfg.ignoreSslErrors !== false };
  if (!cfg.username || !cfg.password) throw new VmwError('AUTH');
  if (!USER.test(String(cfg.username))) throw new VmwError('invalid_input');
  const key = createHash('sha256').update(JSON.stringify([target.origin, target.insecure, cfg.username, cfg.password])).digest('hex');
  const keep = !temporary && !!instanceId;

  let entry = keep ? sessions.get(instanceId) : null;
  if (entry && entry.key !== key) { void entry.pending.then(entry.logout, () => undefined); sessions.delete(instanceId); entry = null; }
  const open = () => {
    const e = { key, pending: login(ctx, target, cfg, { signal, timeoutMs }) };
    e.logout = (s) => logoutOf(ctx, target, s);
    e.pending.catch(() => { if (sessions.get(instanceId) === e) sessions.delete(instanceId); });
    if (keep) sessions.set(instanceId, e);
    return e;
  };
  entry ??= open();
  let s = await entry.pending;

  const relogin = async () => {
    const current = keep ? sessions.get(instanceId) : null;
    if (current && current !== entry) entry = current; // un appel concurrent a déjà reconnecté
    else entry = open();
    s = await entry.pending;
  };

  const call = async (method, self, args = {}) => {
    const body = { _this: self, ...args };
    try {
      return (await post(ctx, target, method, body, { cookie: s.cookie, signal, timeoutMs })).data;
    } catch (e) {
      if (e.code !== 'NOT_AUTHENTICATED') throw e;
      await relogin(); // session expirée : une seule reconnexion
      return (await post(ctx, target, method, body, { cookie: s.cookie, signal, timeoutMs })).data;
    }
  };

  return {
    call,
    get content() { return s.content; },
    get cookie() { return s.cookie; },
    origin: target.origin,
    insecure: target.insecure,
    isVCenter: str(s.content.about?.apiType) === 'VirtualCenter',
    close: () => logoutOf(ctx, target, s),
  };
}

/** Ferme la session d'une instance désactivée ou supprimée. */
export async function closeSession(instanceId) {
  const e = sessions.get(instanceId);
  sessions.delete(instanceId);
  if (e) await e.pending.then(e.logout, () => undefined);
}
