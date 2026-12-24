import { createRoutes } from './routes.js';
import { closeSession } from './session.js';
import { forgetState } from './state.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  await createRoutes(ctx);
  return {
    jobs, mcp,
    onInstanceDisabled: (id) => closeSession(id),
    onInstanceRemoved: async (id) => { await closeSession(id); forgetState(id); },
  };
}
