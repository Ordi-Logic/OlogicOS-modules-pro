// Fournisseur de dépôts (`git:provide`) : lecture seule, bornée au périmètre de l'instance (propriétaire, filtre de dépôts).
// Le jeton reste ici : les modules consommateurs ne reçoivent que des noms, des SHA et des contenus.
import { createClient, GtError } from './client.js';
import { listRepos } from './read.js';
import { scopedRepo } from './validate.js';

const contentPath = (p) => p.split('/').map(encodeURIComponent).join('/');

export function createGitProvider(ctx) {
  async function open(id, repo) {
    const inst = await ctx.getInstance(id);
    const api = createClient(inst.config, ctx, { key: inst.id });
    return { cfg: inst.config, api, full: repo === undefined ? null : scopedRepo(inst.config, repo).full };
  }

  /** ZIP du commit, servi par l'instance elle-même : aucune redirection suivie (le jeton ne part pas ailleurs). */
  async function download(cfg, base, full, sha, maxBytes) {
    let res;
    try {
      res = await ctx.connectors.rest.request({
        url: `${base}api/v1/repos/${full}/archive/${sha}.zip`, maxBytes, timeoutMs: 120_000, responseType: 'buffer',
        insecure: cfg.ignoreSslErrors === true, auth: { type: 'bearer', token: cfg.token.trim() }, headers: { 'user-agent': 'OlogicOS-gitea' },
      });
    } catch (e) { throw new GtError(e.code ?? 'CONNECT'); }
    if (res.status === 401 || res.status === 403) throw new GtError('AUTH');
    if (res.status === 404) throw new GtError('NOT_FOUND');
    if (!res.ok) throw new GtError('PROTOCOL');
    return res.body;
  }

  return {
    async repos(id) {
      const { api, cfg } = await open(id);
      const { repos, truncated } = await listRepos(api, cfg);
      return { repos: repos.map((r) => ({ fullName: r.fullName, private: r.private, defaultBranch: r.defaultBranch, description: r.description })), truncated };
    },
    async branches(id, repo) {
      const { api, full } = await open(id, repo);
      const info = await api.get(`repos/${full}`);
      const { items } = await api.list(`repos/${full}/branches`, {}, { max: 100 });
      return { defaultBranch: info.default_branch, branches: items.map((b) => String(b.name).slice(0, 200)) };
    },
    async releases(id, repo) {
      const { api, full } = await open(id, repo);
      const { items } = await api.list(`repos/${full}/releases`, {}, { max: 50 });
      return { releases: items.filter((r) => !r.draft).map((r) => ({ tag: String(r.tag_name).slice(0, 200), name: String(r.name ?? '').slice(0, 200), prerelease: r.prerelease === true, publishedAt: String(r.published_at ?? '').slice(0, 30) })) };
    },
    /** Dernière release publiée, hors brouillons et préversions. */
    async latestRelease(id, repo) {
      const { api, full } = await open(id, repo);
      await api.get(`repos/${full}`); // distingue dépôt introuvable et dépôt sans release
      let release;
      try { release = await api.get(`repos/${full}/releases/latest`); }
      catch (e) { if (e.code === 'NOT_FOUND') throw new GtError('NO_RELEASE'); throw e; }
      return { tag: String(release.tag_name ?? '') };
    },
    async resolve(id, repo, ref) {
      const { api, full } = await open(id, repo);
      const info = await api.get(`repos/${full}`); // distingue dépôt et référence introuvables
      const name = ref ?? String(info.default_branch ?? '');
      // La liste des commits accepte branche (avec « / »), tag et SHA en paramètre.
      let rows;
      try { rows = await api.get(`repos/${full}/commits`, { sha: name, limit: 1, stat: false, verification: false, files: false }); }
      catch (e) { if (['NOT_FOUND', 'invalid_request'].includes(e.code)) throw new GtError('invalid_ref'); throw e; }
      if (!rows?.[0]?.sha) throw new GtError('invalid_ref');
      return { ref: name, sha: String(rows[0].sha) };
    },
    async readFile(id, repo, sha, path, maxBytes) {
      const { api, full } = await open(id, repo);
      const file = await api.get(`repos/${full}/contents/${contentPath(path)}`, { ref: sha });
      if (file?.type !== 'file') throw new GtError('NOT_FOUND');
      if (file.size > maxBytes || file.encoding !== 'base64') throw new GtError('TOO_LARGE');
      return Buffer.from(file.content, 'base64').toString('utf8');
    },
    async archive(id, repo, sha, maxBytes) {
      const { cfg, api, full } = await open(id, repo);
      return download(cfg, api.base, full, sha, maxBytes);
    },
  };
}
