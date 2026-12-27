import { bind } from './bound.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';
import { createRoutes } from './routes.js';
import { createService } from './service.js';

export async function register(ctx) {
  const service = createService(ctx);
  const seen = new Set(); // instances vues par le job de santé : resynchronisées dès qu'une exposition change
  bind(ctx, { service, seen });
  const resync = () => {
    for (const id of seen) {
      ctx.getInstance(id).then((i) => service.apply(i, { onlyIfChanged: true })).catch((e) => ctx.logger.warn({ instanceId: id, code: e?.code }, 'traefik: resynchronisation échouée'));
    }
  };
  ctx.exposure?.onChange?.(resync);
  // Certificat émis, renouvelé ou retiré du coffre.
  ctx.certificates?.onChange?.(resync);
  await createRoutes(ctx, service);
  return { jobs, mcp, onInstanceDisabled: (id) => seen.delete(String(id)), onInstanceRemoved: (id) => seen.delete(String(id)) };
}
