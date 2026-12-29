import { createMonitor } from './monitor.js';
import { createRoutes } from './routes.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  ctx.monitor = createMonitor(ctx); // repris par les jobs et les outils MCP (le cœur copie ctx)
  createRoutes(ctx, ctx.monitor);
  return { jobs, mcp, onInstanceRemoved: ctx.monitor.forget, instanceHostname: (inst) => inst?.config?.host };
}
