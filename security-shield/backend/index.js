import { createStore } from './state.js';
import { createEngine } from './engine.js';
import { createRoutes } from './routes.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  const engine = createEngine(ctx, createStore(ctx));
  ctx.engine = engine; // repris par les handlers (le cœur copie ctx dans jobs/MCP)
  createRoutes(ctx, engine);
  return { jobs, mcp };
}
