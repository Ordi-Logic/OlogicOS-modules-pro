// Contexte d'une opération, repli SSH (licence gratuite : API en lecture seule) et appels de tâches.
import { createClient } from './session.js';
import { VmwError, str } from './soap.js';
import { loadValue, saveValue, dropValue } from './state.js';

export async function openEnv(ctx, instance, { signal, timeoutMs } = {}) {
  const client = await createClient(instance.config, ctx, { instanceId: instance.id, signal, timeoutMs });
  return { ctx, instance, client, cfg: instance.config };
}

export const sshConfigured = (cfg) => !!(cfg.sshPassword || cfg.sshPrivateKey);

/** Argument shell entre apostrophes. */
export const q = (v) => `'${String(v).replaceAll("'", "'\\''")}'`;

/** Exécuteur SSH sur l'hôte ; la clé d'hôte est épinglée au premier usage. */
export async function sshRunner({ ctx, instance, cfg }) {
  const host = String(cfg.host).trim();
  const port = Number(cfg.sshPort) || 22;
  const pinKey = `hostKey:${host}:${port}`;
  let pin = await loadValue(ctx, instance.id, pinKey);
  if (!pin) {
    pin = (await ctx.connectors.ssh.hostKey({ host, port })).sha256;
    await saveValue(ctx, instance.id, pinKey, pin);
  }
  const target = {
    host, port, username: cfg.sshUsername || 'root', hostKeySha256: pin,
    ...(cfg.sshPrivateKey ? { privateKey: cfg.sshPrivateKey } : { password: cfg.sshPassword }),
  };
  return async (command, { stdin, timeoutMs = 60_000 } = {}) => {
    let r;
    try { r = await ctx.connectors.ssh.exec(target, command, { stdin, timeoutMs }); } catch (e) { throw new VmwError(e.code ?? 'CONNECT'); }
    if (r.code !== 0) throw new VmwError('command_failed');
    return r.stdout;
  };
}

export const forgetHostKey = ({ ctx, instance, cfg }) => dropValue(ctx, instance.id, `hostKey:${String(cfg.host).trim()}:${Number(cfg.sshPort) || 22}`);

/**
 * Écriture : API d'abord ; si la licence l'interdit (`RESTRICTED`), équivalent SSH sur un ESXi autonome.
 */
export async function write(env, viaApi, viaSsh) {
  try {
    return await viaApi();
  } catch (e) {
    if (e.code !== 'RESTRICTED' || env.client.isVCenter || !viaSsh) throw e;
    if (!sshConfigured(env.cfg)) throw new VmwError('SSH_NOT_CONFIGURED');
    const out = await viaSsh(await sshRunner(env));
    return { ...out, via: 'ssh' };
  }
}

/** Lance une méthode « …_Task » et rend l'identifiant de tâche. */
export const startTask = async (client, method, self, args) => ({ task: str((await client.call(method, self, args)).returnval) });
