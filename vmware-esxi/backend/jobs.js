import { collect } from './collect.js';

// Tick fixe ; l'espacement réel suit pollingIntervalSec de l'instance.
export async function collectMetrics(instance, ctx, { signal } = {}) {
  const r = await collect(instance, ctx, { signal });
  return r.status === 'unknown' ? undefined : { status: r.status };
}
