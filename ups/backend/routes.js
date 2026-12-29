// Montées sous /api/modules/ups (JWT exigé par le cœur). Lecture : tous ; plan, armement et exécution : admin.
import { readUps } from './sources.js';
import { validatePlan, checkPlan, principalFor } from './plan.js';
import * as S from './store.js';

const str = (max = 64) => ({ type: 'string', minLength: 1, maxLength: max });
const params = { type: 'object', required: ['id'], properties: { id: str() } };
const sourceParams = { type: 'object', required: ['id', 'source'], properties: { id: str(), source: str() } };
const STATUS = { invalid_input: 400, empty_plan: 409, not_armed: 409, run_active: 409, no_run: 409, plan_unavailable: 409 };

export function createRoutes(ctx, monitor) {
  const { router, getInstance } = ctx;
  const admin = { preHandler: router.requireRole('admin') };
  const userOf = (req) => ({ userId: String(req.currentUser?._id ?? req.currentUser?.id ?? ''), username: req.currentUser?.username ?? null });
  const wrap = (fn) => async (req, reply) => {
    const inst = await getInstance(req.params.id); // 404 si l'instance n'appartient pas au module
    try { return await fn(inst, req, reply); } catch (e) {
      if (!STATUS[e.code]) throw e;
      return reply.code(STATUS[e.code]).send({ error: e.code, message: e.code, ...(e.detail ? { details: e.detail } : {}) });
    }
  };
  const audit = (inst, req, action) => ctx.events.emit('ups.action', { action, by: userOf(req).username }, { instanceId: inst.id, severity: 'info', persist: true });

  router.get('/instances/:id/status', { schema: { params } }, wrap(async (inst) => ({ instanceId: inst.id, ...(await monitor.status(inst.id)), samples: monitor.samples(inst.id) })));
  router.get('/instances/:id/runs', { schema: { params } }, wrap(async (inst) => ({ runs: await S.listRuns(ctx, inst.id) })));
  router.get('/instances/:id/plan', { schema: { params } }, wrap(async (inst) => S.loadPlan(ctx, inst.id)));

  router.post('/instances/:id/check', { schema: { params }, preHandler: router.requireRole('admin', 'operator') }, wrap(async (inst) => monitor.check(inst)));

  // Enregistrer un plan le désarme toujours.
  router.put('/instances/:id/plan', { ...admin, schema: { params, body: { type: 'object' } } }, wrap(async (inst, req) => {
    const plan = validatePlan(req.body);
    await S.savePlan(ctx, inst.id, plan);
    audit(inst, req, 'plan.save');
    return plan;
  }));

  router.post('/instances/:id/arm', { ...admin, schema: { params, body: { type: 'object', additionalProperties: false, required: ['armed'], properties: { armed: { type: 'boolean' } } } } }, wrap(async (inst, req, reply) => {
    const plan = await S.loadPlan(ctx, inst.id);
    let armedBy = null;
    if (req.body.armed) {
      if (!plan.steps.length) throw Object.assign(new Error('empty_plan'), { code: 'empty_plan' });
      armedBy = userOf(req);
      const problems = await checkPlan(ctx, plan, principalFor(armedBy));
      if (problems.length) return reply.code(409).send({ error: 'plan_unavailable', message: 'plan_unavailable', details: problems });
    }
    const next = { ...plan, armed: req.body.armed, armedBy };
    await S.savePlan(ctx, inst.id, next);
    audit(inst, req, req.body.armed ? 'arm' : 'disarm');
    return next;
  }));

  router.post('/instances/:id/run', { ...admin, schema: { params, body: { type: 'object', additionalProperties: false, required: ['simulate'], properties: { simulate: { type: 'boolean' } } } } }, wrap(async (inst, req) => {
    const run = await monitor.runNow(inst, { simulate: req.body.simulate });
    audit(inst, req, req.body.simulate ? 'run.simulate' : 'run.real');
    return run;
  }));
  router.post('/instances/:id/cancel', { ...admin, schema: { params } }, wrap(async (inst, req) => {
    const run = await monitor.cancel(inst.id);
    audit(inst, req, 'cancel');
    return run;
  }));

  // Listes proposées par l'éditeur de plan : lues par les outils MCP, avec les droits de la personne.
  const choices = (path, tool, args, pick) => router.get(path, { ...admin, schema: { params: sourceParams } }, wrap(async (_inst, req) => {
    const r = await ctx.mcp.callTool(tool, { instanceId: req.params.source, ...args }, principalFor(userOf(req)));
    return { items: r?.found && !r.isError ? pick(r.value) : [], available: !!r?.found && !r.isError };
  }));
  choices('/instances/:id/guests/:source', 'proxmox_ve_list_guests', { limit: 500 }, (v) => (v.guests ?? []).map((g) => ({ node: g.node, guestType: g.type, vmid: Number(g.vmid), name: g.name })));
  choices('/instances/:id/hosts/:source', 'network_scanner_list_hosts', { limit: 200 }, (v) => (v.hosts ?? []).map((h) => ({ ip: h.ip, mac: h.macAddress ?? null, name: h.customLabel || h.hostname || h.ip })));

  router.post('/test-connection', { ...admin, schema: { body: { type: 'object', additionalProperties: true } } }, async (req) => {
    let cfg = req.body?.config ?? req.body ?? {};
    if (req.body?.instanceId) { const inst = await getInstance(req.body.instanceId); cfg = { ...inst.config, ...Object.fromEntries(Object.entries(cfg).filter(([, v]) => v !== '********')) }; if (cfg.host !== inst.config.host) cfg = req.body.config ?? {}; }
    try {
      const r = await readUps(cfg, ctx);
      return { ok: true, model: r.model, charge: r.charge };
    } catch (e) { return { ok: false, error: e.code ?? 'error' }; }
  });
}
