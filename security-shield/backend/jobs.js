export async function scan(instance, ctx, { signal } = {}) {
  const { engine } = ctx;
  engine.setInterval(Number(instance.config?.scanIntervalMin ?? 15));
  if (!engine.due()) return { status: 'ok' };
  const sources = await engine.build({ signal });
  return { status: sources.some((s) => !s.ok) ? 'degraded' : 'ok' };
}
