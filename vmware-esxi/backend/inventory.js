// Lecture de l'inventaire par PropertyCollector (paginé), et suivi des tâches vSphere.
import { arr, str, num, moref, faultCode, VmwError } from './soap.js';

const PAGE = 500;
const MAX_OBJECTS = 5000;

const readObjects = (objects) => arr(objects).map((o) => ({
  ref: str(o.obj), type: o.obj?.['@type'],
  props: Object.fromEntries(arr(o.propSet).map((p) => [str(p.name), p.val])),
}));

async function collectPages(client, specSet) {
  const pc = client.content.propertyCollector;
  const out = [];
  let r = (await client.call('RetrievePropertiesEx', pc, { specSet, options: { maxObjects: PAGE } })).returnval;
  while (r) {
    out.push(...readObjects(r.objects));
    const token = str(r.token);
    if (!token || out.length >= MAX_OBJECTS) break;
    r = (await client.call('ContinueRetrievePropertiesEx', pc, { token })).returnval;
  }
  return out;
}

/** Propriétés d'objets connus. `refs` : identifiants du type `type`. */
export async function retrieve(client, type, refs, paths) {
  const list = arr(refs);
  if (!list.length) return [];
  return collectPages(client, { propSet: { type, pathSet: paths }, objectSet: list.map((r) => ({ obj: moref(type, r) })) });
}

export async function retrieveOne(client, type, ref, paths) {
  const [o] = await retrieve(client, type, ref, paths);
  if (!o) throw new VmwError('NOT_FOUND', 404);
  return o.props;
}

/** Tous les objets d'un type sous la racine (vue temporaire). */
export async function retrieveAll(client, type, paths) {
  const view = (await client.call('CreateContainerView', client.content.viewManager, { container: client.content.rootFolder, type, recursive: true })).returnval;
  try {
    return await collectPages(client, {
      propSet: { type, pathSet: paths },
      objectSet: { obj: view, skip: true, selectSet: { '@xsi:type': 'TraversalSpec', name: 'view', type: 'ContainerView', path: 'view', skip: false } },
    });
  } finally {
    await client.call('DestroyView', view).catch(() => undefined);
  }
}

/** Remonte les parents d'un objet jusqu'à la racine : [{ type, ref, name, props }]. */
export async function ancestors(client, type, ref) {
  const out = [];
  let cur = { type, ref };
  for (let i = 0; i < 12 && cur.ref; i += 1) {
    const paths = cur.type === 'Datacenter' ? ['name', 'parent', 'vmFolder'] : ['name', 'parent'];
    const props = await retrieveOne(client, cur.type, cur.ref, paths);
    out.push({ ...cur, name: str(props.name), props });
    cur = { type: props.parent?.['@type'], ref: str(props.parent) };
  }
  return out;
}

export async function taskInfo(client, task) {
  const info = (await retrieveOne(client, 'Task', task, ['info'])).info;
  const error = info?.error?.fault;
  return {
    state: str(info?.state), progress: num(info?.progress), result: info?.result,
    error: str(info?.state) === 'error' ? faultCode(error?.['@xsi:type']) : null,
  };
}

/** Attend la fin d'une tâche et rend son résultat. */
export async function waitTask(client, task, { timeoutMs = 60_000, everyMs = 500 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const t = await taskInfo(client, task);
    if (t.state === 'success') return t.result;
    if (t.state === 'error') throw new VmwError(t.error ?? 'fault');
    if (Date.now() > until) throw new VmwError('TIMEOUT');
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
