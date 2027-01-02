import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import type { Repo, Snapshot } from './useGitea';

const repo = (fullName: string, over: Partial<Repo> = {}): Repo => ({
  fullName, owner: fullName.split('/')[0], name: fullName.split('/')[1], private: true, archived: false, fork: false, defaultBranch: 'main', description: null, language: null, stars: 0,
  pushedAt: '2026-01-01T00:00:00Z', url: `https://git.lan/${fullName}`, canAdmin: true, canPush: true, collectedAt: '2026-01-01T00:00:00Z', error: null,
  runs: [], pulls: [], issues: [], releases: [], ...over,
});
const snap = (): Snapshot => ({
  ts: '2026-01-01T00:00:00Z', status: 'ok', truncated: false, missing: [], version: '29.0.0', features: { runs: true, rerun: true, cancel: true },
  counts: { repos: 2, collected: 2, ciFailing: 1, pulls: 1, issues: 0 },
  repos: [
    repo('acme/api', {
      runs: [{ id: 10, workflowId: 'ci.yml', name: 'Build', branch: 'main', event: 'push', status: 'completed', conclusion: 'failure', createdAt: '2026-01-01T00:00:00Z', url: null }],
      pulls: [{ number: 3, title: 'Feature', author: 'bob', draft: false, head: 'f', base: 'main', reviewers: 0, createdAt: '2026-01-01T00:00:00Z', url: null }],
    }),
    repo('me/site'),
  ],
});
const apiFetch = vi.fn();
let roles: string[] = ['admin', 'operator'];

vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useModuleEvents: () => undefined,
  useAuthRole: (wanted: string[]) => wanted.some((r) => roles.includes(r)),
  InstancePicker: () => null,
  useInstances: () => ({ data: [{ id: 'a', name: 'GH', enabled: true, status: 'ok', config: {} }] }),
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:gitea', fr, true, true);
  i18n.addResourceBundle('en', 'mod:gitea', en, true, true);
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  roles = ['admin', 'operator'];
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/latest')) return { snapshot: snap() };
    if (url.endsWith('/test-connection')) return { ok: true, login: 'me', repoCount: 2, owners: ['acme', 'me'], version: '29.0.0' };
    return { ok: true };
  });
});

describe('locales', () => {
  const keys = (o: object, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${p}${k}.`) : [`${p}${k}`]));
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) && !f.includes('.test.') ? [join(d, f)] : []));
  const has = (path: string) => path.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Record<string, unknown>)[k] : undefined), fr) !== undefined;
  it('FR et EN ont exactement les mêmes clés', () => expect(keys(fr).sort()).toEqual(keys(en).sort()));
  it('aucune couleur hexadécimale en dur dans l\'UI du module', () => {
    for (const file of walk(__dirname)) expect(readFileSync(file, 'utf8'), file).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?!\w)/);
  });
  it('toutes les clés statiques utilisées par t(...) existent', () => {
    const missing = walk(__dirname).flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([A-Za-z0-9_.-]+)'/g)].map((m) => m[1]).filter((k) => !has(k)));
    expect(missing).toEqual([]);
  });
});

describe('Workspace', () => {
  it('filtre par propriétaire et relance les jobs en échec', async () => {
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace initialInstanceId="a" />);
    expect(await screen.findAllByTestId('gt-repo')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Propriétaire'), { target: { value: 'me' } });
    expect(screen.getAllByTestId('gt-repo')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Propriétaire'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('tab', { name: 'CI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Relancer les échecs' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/gitea/instances/a/repos/acme/api/runs/10/rerun', { method: 'POST', json: { failedOnly: true } }));
  });
  it('fusion : confirmation obligatoire avant l\'appel', async () => {
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace initialInstanceId="a" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'PR et issues' }));
    fireEvent.click(within(screen.getByTestId('gt-pull')).getByRole('button', { name: 'Fusionner' }));
    expect(apiFetch.mock.calls.some(([u]) => String(u).endsWith('/merge'))).toBe(false);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Fusionner' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/gitea/instances/a/repos/acme/api/pulls/3/merge', { method: 'POST', json: { method: 'merge' } }));
  });
  it('PR et issues, Administration : panneaux repliés par défaut et dépliables même sans administration', async () => {
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace initialInstanceId="a" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'PR et issues' }));
    const closed = () => screen.getAllByRole('button', { expanded: false });
    expect(closed()).toHaveLength(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Administration' }));
    expect(closed()).toHaveLength(1);
    fireEvent.click(closed()[0]);
    expect(screen.getByRole('button', { expanded: true })).toBeEnabled();
  });
  it('viewer : ni actions ni onglet Administration', async () => {
    roles = ['viewer'];
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace initialInstanceId="a" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'CI' }));
    expect(screen.queryByRole('button', { name: 'Relancer' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Administration' })).toBeNull();
  });
});

describe('Widget et réglages', () => {
  it('widget : workflows en échec', async () => {
    const { default: Widget } = await import('./Widget');
    render(<Widget instanceId="a" mode="single" />);
    expect(await screen.findByText('Build')).toHaveClass('text-hud-danger');
  });
  it('réglages : jeton jamais pré-rempli ni renvoyé masqué', async () => {
    const { default: Settings } = await import('./Settings');
    const instance = { id: 'a', moduleId: 'gitea', name: 'P', enabled: true, status: 'ok', lastSeenAt: null, tags: [], createdAt: '', updatedAt: '', config: { token: '********', baseUrl: 'https://git.lan' } } as never;
    render(<Settings moduleId="gitea" instance={instance} onClose={() => undefined} />);
    expect((document.querySelector('input[type="password"]') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Tester la connexion' }));
    expect(await screen.findByRole('status')).toHaveTextContent('acme, me');
    const call = apiFetch.mock.calls.find(([u]) => String(u).endsWith('/test-connection'));
    expect(JSON.stringify(call?.[1])).not.toContain('********');
  });
});
