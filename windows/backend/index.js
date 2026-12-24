import { forget, loadLatest } from './state.js';
import { createRoutes } from './routes.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';
import { createWindowsExecutor } from './executor.js';

export async function register(ctx) {
  await createRoutes(ctx);
  return { jobs, mcp, windowsExecutor: createWindowsExecutor(ctx), onInstanceRemoved: forget, instanceHostname: async (id) => (await loadLatest(ctx, id))?.hostname ?? null };
}
