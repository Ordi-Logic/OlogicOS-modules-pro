// Fournisseur de dépôts (`git:provide`) : lecture seule, bornée au périmètre de l'instance (propriétaire, filtre de dépôts).
// Le jeton reste ici : les modules consommateurs ne reçoivent que des noms, des SHA et des contenus.
import { createClient, API_ORIGIN, GhError } from './client.js';
import { listRepos } from './read.js';
import { scopedRepo, branchPath } from './validate.js';

const ARCHIVE_HOST = 'codeload.github.com';
const REDIRECTS = [301, 302, 307, 308];
const contentPath = (p) => p.split('/').map(encodeURIComponent).join('/');

export function createGitProvider(ctx) {
  async function open(id, repo) {
    const inst = await ctx.getInstance(id);
    const api = createClient(inst.config, ctx, { key: inst.id });
    return { cfg: inst.config, api, full: repo === undefined ? null : scopedRepo(inst.config, repo).full };
  }

  /** ZIP du commit : GitHub redirige vers un hôte d'archives fixe, suivi sans l'en-tête d'autorisation. */
  async function download(token, full, sha, maxBytes) {
    const send = async (url, auth) => {
      try {
        return await ctx.connectors.rest.request({
          url, maxBytes, timeoutMs: 120_000, responseType: 'buffer',
          headers: { accept: 'application/vnd.github+json', 'user-agent': 'OlogicOS-github', ...(auth ? { authorization: `Bearer ${token}` } : {}) },
        });
      } catch (e) { throw new GhError(e.code ?? 'CONNECT'); }
    };
    let res = await send(`${API_ORIGIN}/repos/${full}/zipball/${sha}`, true);
    for (let i = 0; i < 3 && REDIRECTS.includes(res.status); i += 1) {
      let to;
      try { to = new URL(String(res.headers.location)); } catch { throw new GhError('PROTOCOL'); }
      const api = to.origin === API_ORIGIN; // dépôt renommé : même API, le jeton suit
      if (!api && (to.protocol !== 'https:' || to.hostname !== ARCHIVE_HOST || to.port || to.username)) throw new GhError('PROTOCOL');
      res = await send(to.href, api);
    }
    if (res.status === 401 || res.status === 403) throw new GhError('AUTH');
    if (res.status === 404) throw new GhError('NOT_FOUND');
    if (!res.ok) throw new GhError('PROTOCOL');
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
      catch (e) { if (e.code === 'NOT_FOUND') throw new GhError('NO_RELEASE'); throw e; }
      return { tag: String(release.tag_name ?? '') };
    },
    async resolve(id, repo, ref) {
      const { api, full } = await open(id, repo);
      const info = await api.get(`repos/${full}`); // distingue dépôt et référence introuvables
      const name = ref ?? String(info.default_branch ?? '');
      let commit;
      try { commit = await api.get(`repos/${full}/commits/${branchPath(name)}`); }
      catch (e) { if (['NOT_FOUND', 'invalid_request'].includes(e.code)) throw new GhError('invalid_ref'); throw e; }
      return { ref: name, sha: String(commit.sha) };
    },
    async readFile(id, repo, sha, path, maxBytes) {
      const { api, full } = await open(id, repo);
      const file = await api.get(`repos/${full}/contents/${contentPath(path)}`, { ref: sha });
      if (file?.type !== 'file') throw new GhError('NOT_FOUND');
      if (file.size > maxBytes || file.encoding !== 'base64') throw new GhError('TOO_LARGE');
      return Buffer.from(file.content, 'base64').toString('utf8');
    },
    async archive(id, repo, sha, maxBytes) {
      const { cfg, full } = await open(id, repo);
      return download(cfg.token.trim(), full, sha, maxBytes);
    },
  };
}
