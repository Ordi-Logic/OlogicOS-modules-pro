// Exécution commune aux routes et aux outils MCP : session, audit et libellé de cible.
import { openEnv } from './env.js';
import { audit } from './state.js';

export async function perform(ctx, instance, action, target, fn, { userId, signal } = {}) {
  try {
    const env = await openEnv(ctx, instance, { signal });
    const result = await fn(env);
    await audit(ctx, instance, action, target, 'ok', userId);
    return result ?? {};
  } catch (e) {
    await audit(ctx, instance, action, target, e.code ?? 'error', userId);
    throw e;
  }
}
