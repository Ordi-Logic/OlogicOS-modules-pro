import { collect } from './collect.js';
import { runDueSchedules } from './schedule.js';

// Tick fixe (5 s) ; l'espacement réel suit pollingIntervalSec de l'instance (voir collect.js).
export async function collectMetrics(instance, ctx) {
  // Les sauvegardes planifiées suivent ce tick : un second job écraserait l'état de l'instance avec « ok ».
  await runDueSchedules(instance, ctx).catch((e) => ctx.logger?.warn?.({ err: e.code ?? 'error' }, 'postgres-manager: planification ignorée'));
  const r = await collect(instance, ctx);
  // Tick sauté : on garde le dernier état connu, sinon le scheduler repasserait l'instance à « ok ».
  return r.status === 'unknown' || r.skipped ? undefined : { status: r.status };
}
