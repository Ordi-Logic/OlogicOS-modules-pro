// Routes de sauvegarde de l'interface : droits, validation, suivi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackupRoutes } from '../backend/backupRoutes.js';

function setup(instance) {
  const routes = {};
  const add = (method) => (url, opts, handler) => { routes[`${method} ${url}`] = { opts, handler }; };
  const ctx = {
    router: { get: add('GET'), post: add('POST'), put: add('PUT'), requireRole: (...roles) => roles },
    getInstance: async () => instance,
    events: { emit: () => {} },
    storage: { list: async () => [{ ref: 'ftp:1', name: 'NAS', access: 'write' }, { ref: 'ftp:2', name: 'RO', access: 'read' }] },
  };
  createBackupRoutes(ctx);
  const req = (body) => ({ params: { id: instance.id }, body, currentUser: { role: 'admin', id: 'u1' } });
  const url = '/instances/:id/backups';
  return { routes, get: () => routes[`GET ${url}`].handler(req()), post: (body) => routes[`POST ${url}`].handler(req(body), { code: () => {} }) };
}

test('sauvegardes : réservées aux admins, entrées refusées, historique', async () => {
  const instance = { id: 'postgres-routes', enabled: true, config: {} };
  const { routes, get, post } = setup(instance);
  for (const r of Object.values(routes)) assert.deepEqual(r.opts.preHandler, ['admin']);
  await assert.rejects(post({ database: 'app' }), (e) => e.message === 'NO_STORAGE' && e.statusCode === 400);
  await assert.rejects(post({ database: 'template1', storage: 'ftp:1' }), (e) => e.statusCode === 403);
  const data = await get();
  assert.deepEqual(data.backups, []);
  assert.deepEqual(data.storages, [{ ref: 'ftp:1', name: 'NAS' }]);
  instance.enabled = false;
  await assert.rejects(post({ database: 'app', storage: 'ftp:1' }), (e) => e.message === 'DISABLED' && e.statusCode === 409);
});
