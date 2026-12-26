// Routes sous /api/modules/security-shield (JWT exigé par le cœur). Lecture filtrée par lecteur ; corrections : admin.
import { fromRequest } from './principal.js';

const STATUS = { FORBIDDEN: 403, FINDING_NOT_FOUND: 404, NOT_FIXABLE: 409, BUSY: 409, REFUSED: 409, UNAVAILABLE: 503 };
const params = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^[0-9a-f]{24}$' } } };

const toHttp = (e) => (STATUS[e?.code] ? Object.assign(new Error(e.code), { statusCode: STATUS[e.code] }) : e);

export function createRoutes(ctx, engine) {
  const { router } = ctx;
  const admin = router.requireRole('admin');
  const wrap = (fn) => async (req, reply) => { try { return await fn(fromRequest(req), req, reply); } catch (e) { throw toHttp(e); } };

  router.get('/summary', wrap((p) => engine.summary(p)));
  router.get('/findings', wrap(async (p) => ({ findings: await engine.findings(p) })));
  router.get('/paths', wrap(async (p) => ({ paths: await engine.paths(p) })));
  router.get('/history', wrap(async (p) => ({ history: await engine.history(p) })));
  router.get('/runs', wrap((p) => engine.runs(p)));
  router.post('/scan', { preHandler: router.requireRole('admin', 'operator') }, wrap(async (p) => { await engine.build({}); return engine.summary(p); }));
  router.get('/findings/:id/fix', { preHandler: admin, schema: { params } }, wrap((p, req) => engine.preview(p, req.params.id)));
  router.post('/findings/:id/fix', { preHandler: admin, schema: { params, body: { type: 'object', additionalProperties: false, required: ['confirm'], properties: { confirm: { const: true } } } } }, wrap(async (p, req, reply) => {
    const { run } = await engine.apply(p, req.params.id);
    return reply.code(202).send(run);
  }));
}
