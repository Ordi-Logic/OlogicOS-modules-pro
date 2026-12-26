import { forget } from './state.js';
import { createRoutes } from './routes.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';
import { recordBackupEvent } from './platform.js';

export async function register(ctx) {
  ctx.events.onAny?.(recordBackupEvent);
  await createRoutes(ctx);
  return { jobs, mcp, onInstanceRemoved: forget };
}
