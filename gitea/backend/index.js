import { forgetClient, baseUrlOf } from './client.js';
import { forget } from './state.js';
import { createRoutes } from './routes.js';
import { createGitProvider } from './provider.js';
import * as jobs from './jobs.js';
import * as mcp from './mcp.js';

export async function register(ctx) {
  await createRoutes(ctx);
  ctx.gitProvider?.register(createGitProvider(ctx));
  return {
    jobs, mcp,
    onInstanceRemoved: (id) => { forget(id); forgetClient(id); },
    instanceHostname: async (id) => {
      try { return new URL(baseUrlOf((await ctx.getInstance(id)).config)).hostname; } catch { return null; }
    },
  };
}
