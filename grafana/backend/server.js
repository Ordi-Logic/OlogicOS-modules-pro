// Association facultative au serveur qui héberge Grafana : un conteneur (docker-manager) ou un service
// (linux-host-monitor). Tout passe par leurs outils MCP, avec les droits de la personne qui agit.
import * as V from './validate.js';
import { col } from './state.js';

export const KINDS = { docker: 'docker-manager', linux: 'linux-host-monitor' };

async function call(ctx, principal, tool, args) {
  if (!ctx.mcp) throw V.bad('TARGET_UNAVAILABLE');
  const r = await ctx.mcp.callTool(tool, args, principal);
  if (!r?.found) throw V.bad('TARGET_UNAVAILABLE');
  if (r.isError) throw V.bad('TARGET_ERROR');
  if (typeof r.value !== 'string') return r.value;
  try { return JSON.parse(r.value); } catch { throw V.bad('TARGET_ERROR'); }
}

export async function getLink(ctx, instanceId) {
  try {
    const doc = await col(ctx, instanceId, 'link')?.findOne({ key: 'link' });
    return doc ? { kind: doc.kind, targetInstanceId: doc.targetInstanceId, name: doc.name } : null;
  } catch { return null; }
}

/** `link` null = dissocier. La cible doit exister et être visible de la personne. */
export async function setLink(ctx, instanceId, link, principal) {
  const c = col(ctx, instanceId, 'link');
  if (!c) throw V.bad('STORAGE_UNAVAILABLE');
  if (!link) { await c.deleteMany({ key: 'link' }); return null; }
  const moduleId = KINDS[link.kind];
  if (!moduleId) throw V.bad();
  const name = link.kind === 'docker' ? V.container(link.name) : V.unit(link.name || 'grafana-server');
  const targets = await call(ctx, principal, 'ologicos_list_instances', { moduleId });
  if (!Array.isArray(targets) || !targets.some((t) => t.instanceId === link.targetInstanceId)) throw V.bad('TARGET_NOT_FOUND');
  const value = { kind: link.kind, targetInstanceId: link.targetInstanceId, name };
  await c.updateOne({ key: 'link' }, { $set: value }, { upsert: true });
  return value;
}

async function linked(ctx, instanceId) {
  const link = await getLink(ctx, instanceId);
  if (!link) throw V.bad('NOT_LINKED');
  return link;
}

export async function serverStatus(ctx, instanceId, principal) {
  const link = await linked(ctx, instanceId);
  const args = { instanceId: link.targetInstanceId };
  if (link.kind === 'docker') {
    const r = await call(ctx, principal, 'docker_manager_list_containers', args);
    const c = r?.containers?.find((x) => x.name === link.name);
    if (!c) throw V.bad('CONTAINER_NOT_FOUND');
    return { link, state: c.state, detail: c.status ?? null, version: c.image ?? null };
  }
  const r = await call(ctx, principal, 'linux_host_monitor_manage_service', { ...args, serviceName: link.name, action: 'status' });
  return { link, state: r.active, detail: r.sub ?? null, version: null };
}

export async function serverLogs(ctx, instanceId, principal, lines = 100) {
  const link = await linked(ctx, instanceId);
  const n = Math.max(1, Math.min(200, Number(lines) || 100));
  const args = { instanceId: link.targetInstanceId };
  if (link.kind === 'docker') {
    const r = await call(ctx, principal, 'docker_manager_get_container_logs', { ...args, containerIdOrName: link.name, tail: n });
    return { link, untrusted: true, text: (r.lines ?? []).join('\n').slice(-20_000) };
  }
  const r = await call(ctx, principal, 'linux_host_monitor_manage_service', { ...args, serviceName: link.name, action: 'logs', lines: n });
  return { link, untrusted: true, text: String(r.text ?? '').slice(-20_000) };
}

export async function serverControl(ctx, instanceId, principal, action) {
  const link = await linked(ctx, instanceId);
  if (!['start', 'stop', 'restart'].includes(action)) throw V.bad();
  const args = { instanceId: link.targetInstanceId };
  if (link.kind === 'docker') await call(ctx, principal, 'docker_manager_control_container', { ...args, containerIdOrName: link.name, action });
  else {
    if (action !== 'restart') throw V.bad('unsupported_action');
    await call(ctx, principal, 'linux_host_monitor_manage_service', { ...args, serviceName: link.name, action });
  }
  return { ok: true, action, target: link.name };
}
