import { createRoutes } from './routes.js';
import { forget } from './status.js';
import { forgetOperations } from './ops.js';
import { exposures, mountedProjects } from './expose.js';
import { createDriver } from './files.js';
import { PmError } from './validate.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';
import { forgetSetup } from './setup.js';

// ctx = { moduleId, router, connectors (ssh, docker), federation, dockerHosts, db, events, logger, getInstance }
export async function register(ctx) {
  await createRoutes(ctx);
  // Projets montés dans le gestionnaire de fichiers ; la référence porte l'`uid`, qu'un projet recréé ne reprend pas.
  ctx.storageMounts?.register({
    list: async (instanceId) => (await mountedProjects(ctx, instanceId)).map((p) => ({ id: p.uid, name: p.app })),
    open: async (instanceId, uid) => {
      const project = (await mountedProjects(ctx, instanceId)).find((p) => p.uid === uid);
      if (!project) throw new PmError('NOT_FOUND');
      return createDriver(ctx, await ctx.getInstance(instanceId), project.app);
    },
  });
  return { jobs, mcp, exposures: (instance) => exposures(ctx, instance), onInstanceRemoved: (id) => { forget(id); forgetOperations(id); forgetSetup(id); } };
}
