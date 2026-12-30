import { collect } from './collect.js';

// Tick fixe (15 s) ; l'espacement réel suit pollingIntervalSec. Tick sauté : rien, pour ne pas écraser l'état.
export async function collectMetrics(instance, ctx, { signal } = {}) {
  const r = await collect(instance, ctx, { signal });
  return r ? { status: r.status } : undefined;
}
