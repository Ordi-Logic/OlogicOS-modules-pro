// Fournisseur `windowsExec` du déploiement d'applications : exécute un script PowerShell construit par le cœur.
// Toujours sur le point de terminaison standard : un point JEA (supervision) refuse par conception d'installer quoi que ce soit.
// Le compte de l'instance doit donc être administrateur ; sinon le script lui-même s'arrête (ADMIN_REQUIRED).
import { runSections } from './collector.js';
import { normConfig } from './validate.js';

/** Une seule ligne, sans guillemet ni accent à échapper : identique par WinRM (PSRP) et sur stdin d'OpenSSH. */
export const encodeScript = (script) => `& ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(script, 'utf8').toString('base64')}'))))`;

export const createWindowsExecutor = (ctx) => ({
  /** Sortie texte du script. Erreurs : codes du connecteur (AUTH, TIMEOUT…), jamais le script ni la sortie. */
  async run(instanceId, script, { timeoutMs = 60_000 } = {}) {
    const { config } = await ctx.getInstance(instanceId);
    const cfg = normConfig({ ...config, winrmConfigurationName: '' });
    const sec = await runSections(ctx, cfg, [{ key: 'deploy', commands: [{ name: 'Invoke-Expression', params: { Command: encodeScript(script) } }] }], { timeoutMs });
    return sec.deploy.text;
  },
});
