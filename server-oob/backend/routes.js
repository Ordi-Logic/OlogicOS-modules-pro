import { collect, liveSel } from './collect.js';
import { stateOf, loadLatest, loadHistory, audit } from './state.js';
import { setAuto, setManual } from './fan.js';
import * as A from './actions.js';
import { fetchSnmp } from './snmp.js';
import { OobError, normConfig, POWER_ACTIONS, VENDORS, PROTOCOLS } from './validate.js';

const MASK = '********';
const str = (max = 255) => ({ type: 'string', maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str(64) } };

// Traduit une erreur en réponse HTTP : code seulement, jamais le message brut ni de secret.
function toHttp(e) {
  if (!(e instanceof OobError) && !e?.code) throw e;
  const bad = ['invalid_input', 'invalid_target', 'invalid_request'];
  const conflict = ['UNSUPPORTED', 'NO_TELEMETRY', 'OVER_TEMPERATURE', 'FAILSAFE_LATCHED'];
  const statusCode = bad.includes(e.code) ? 400 : e.code === 'NOT_FOUND' ? 404 : ['FORBIDDEN', 'FAN_CONTROL_DISABLED'].includes(e.code) ? 403 : conflict.includes(e.code) ? 409 : 502;
  return Object.assign(new Error(e.code ?? 'error'), { statusCode });
}

export async function createRoutes(ctx) {
  const { router, getInstance } = ctx;
  const act = { preHandler: router.requireRole('admin', 'operator') };
  const userOf = (req) => req.currentUser && String(req.currentUser._id ?? req.currentUser.id);
  const wrapErr = async (fn) => { try { return await fn(); } catch (e) { throw toHttp(e); } };
  const doAction = (name, target, fn) => async (req) => {
    const inst = await getInstance(req.params.id); // 404 si l'instance n'appartient pas au module
    const tgt = target(req);
    try {
      const r = await wrapErr(() => fn(inst, req));
      await audit(ctx, inst, name, tgt, 'ok', userOf(req));
      return r;
    } catch (e) {
      await audit(ctx, inst, name, tgt, e.message ?? 'error', userOf(req));
      throw e;
    }
  };

  // ── Instantané & historique (mémoire/Mongo, aucun appel BMC) ────────────────────────────────
  router.get('/instances/:id/latest', { schema: { params } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { instanceId: inst.id, snapshot: await loadLatest(ctx, inst.id) };
  });
  router.get('/instances/:id/history', { schema: { params, querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 120, default: 60 } } } } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { instanceId: inst.id, samples: await loadHistory(ctx, inst.id, req.query.limit) };
  });
  router.get('/instances/:id/sel', { schema: { params } }, async (req) => {
    const inst = await getInstance(req.params.id);
    return { instanceId: inst.id, entries: await wrapErr(() => liveSel(inst, ctx)) };
  });
  router.post('/instances/:id/refresh', { schema: { params }, ...act }, async (req) => {
    const inst = await getInstance(req.params.id);
    if (!inst.enabled) throw Object.assign(new Error('Instance désactivée'), { statusCode: 409 });
    const r = await collect(inst, ctx, { force: true });
    return { status: r.status, snapshot: stateOf(inst.id).snapshot };
  });

  // ── Actions (admin/operator ; audit + événement persisté) ───────────────────────────────────
  router.post('/instances/:id/power', { schema: { params, body: { type: 'object', required: ['action'], additionalProperties: false, properties: { action: { type: 'string', enum: POWER_ACTIONS } } } }, ...act },
    doAction('power', (req) => req.body.action, (inst, req) => A.power(inst, ctx, req.body.action)));
  router.post('/instances/:id/led', { schema: { params, body: { type: 'object', required: ['on'], additionalProperties: false, properties: { on: { type: 'boolean' } } } }, ...act },
    doAction('led', (req) => (req.body.on ? 'on' : 'off'), (inst, req) => A.setLed(inst, ctx, req.body.on)));
  router.post('/instances/:id/sel/clear', { schema: { params }, ...act },
    doAction('sel.clear', () => 'sel', (inst) => A.clearSel(inst, ctx)));
  router.post('/instances/:id/fans', {
    schema: { params, body: { type: 'object', required: ['mode'], additionalProperties: false, properties: { mode: { type: 'string', enum: ['auto', 'manual'] }, percent: { type: 'integer', minimum: 15, maximum: 100 } } } }, ...act,
  }, doAction('fans', (req) => (req.body.mode === 'auto' ? 'auto' : `manual:${req.body.percent}`), async (inst, req) => {
    const cfg = normConfig(inst.config);
    if (req.body.mode === 'auto') { await setAuto(cfg, ctx, inst, { reason: 'user' }); } else {
      if (req.body.percent === undefined) throw new OobError('invalid_input');
      await setManual(cfg, ctx, inst, req.body.percent);
    }
    return { ok: true, fanControl: stateOf(inst.id).fan };
  }));

  // ── Test de connexion (formulaire non enregistré) ───────────────────────────────────────────
  // admin uniquement : fait contacter un hôte arbitraire au serveur avec des identifiants saisis.
  router.post('/test-connection', {
    preHandler: router.requireRole('admin'),
    schema: { body: { type: 'object', required: ['host'], additionalProperties: false, properties: { instanceId: str(64), host: str(253), httpsPort: { type: 'integer', minimum: 1, maximum: 65535 }, username: str(64), password: str(256), vendor: { type: 'string', enum: VENDORS }, protocol: { type: 'string', enum: PROTOCOLS }, ignoreSslErrors: { type: 'boolean' }, snmpEnabled: { type: 'boolean' }, snmpVersion: { type: 'string', enum: ['v2c', 'v3'] }, snmpPort: { type: 'integer', minimum: 1, maximum: 65535 }, snmpCommunity: str(256), snmpV3User: str(64), snmpV3Level: { type: 'string', enum: ['noAuthNoPriv', 'authNoPriv', 'authPriv'] }, snmpV3AuthKey: str(256), snmpV3PrivKey: str(256) } } },
  }, async (req) => {
    const cfg = { ...req.body };
    const blank = (v) => !v || v === MASK;
    if ((blank(cfg.username) || blank(cfg.password)) && cfg.instanceId) { // champs masqués/vides : on réutilise ceux de l'instance stockée
      const stored = await getInstance(cfg.instanceId);
      // Le mot de passe stocké n'est réutilisé que si la cible (hôte, port, compte) n'a pas changé.
      const s = stored.config;
      if (cfg.host !== s.host || Number(cfg.httpsPort ?? 443) !== Number(s.httpsPort ?? 443) || (blank(cfg.password) && !blank(cfg.username) && cfg.username !== s.username)) return { ok: false, error: 'invalid_input' };
      if (blank(cfg.username)) cfg.username = stored.config.username;
      if (blank(cfg.password)) cfg.password = stored.config.password;
    }
    let snmpBlocked = false;
    if (cfg.snmpEnabled && cfg.instanceId) { // secrets SNMP stockés : seulement vers le même hôte et le même port
      const s = (await getInstance(cfg.instanceId)).config;
      const same = cfg.host === s.host && Number(cfg.snmpPort ?? 161) === Number(s.snmpPort ?? 161);
      for (const k of ['snmpCommunity', 'snmpV3AuthKey', 'snmpV3PrivKey']) {
        if (!blank(cfg[k]) || !s[k]) continue;
        if (same) cfg[k] = s[k]; else snmpBlocked = true;
      }
    }
    const testSnmp = async () => {
      if (!cfg.snmpEnabled) return null;
      if (snmpBlocked) return { ok: false, error: 'invalid_input' };
      try {
        const n = normConfig(cfg);
        if (!n.snmp) return null;
        const { idle } = await fetchSnmp(n, ctx);
        return { ok: true, ...(idle ? { idle } : {}) };
      } catch (e) { return { ok: false, error: e.code ?? 'error' }; }
    };
    const snmp = await testSnmp();
    try {
      const r = await A.probe(cfg, ctx, { timeoutMs: 8000 });
      return { snmp, ok: true, model: r.model, serviceTag: r.serviceTag, serial: r.serial, bmcFirmware: r.bmcFirmware, biosVersion: r.biosVersion, powerState: r.powerState, engine: r.engine };
    } catch (e) { return { snmp, ok: false, error: e.code ?? 'error' }; }
  });
}
