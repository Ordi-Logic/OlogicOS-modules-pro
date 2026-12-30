import { describe, expect, it, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import en from '../locales/en.json';

const snapshot = {
  ts: '2026-01-01T00:00:00Z', status: 'degraded', adminConfigured: false, version: '11.4.0', database: 'ok', org: 'Main Org.',
  datasources: [{ uid: 'ds2', name: 'Loki', type: 'loki', url: '', database: null, isDefault: false, readOnly: false, health: 'error' }],
  alerts: [{ fingerprint: 'f1', name: 'CPU', severity: null, folder: null, startsAt: null, summary: null, labels: {} }],
  unavailable: [], counts: { datasources: 1, unhealthy: 1, dashboards: 1, firing: 1 },
};
const apiFetch = vi.fn();
let admin = true;

vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useModuleEvents: () => undefined,
  useAuthRole: (roles: string[]) => admin || roles.includes('operator'),
  InstancePicker: () => null,
  useInstances: () => ({ data: [{ id: 'a', name: 'Grafana-Main', enabled: true, status: 'ok', config: {} }] }),
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  getI18n().addResourceBundle('fr', 'mod:grafana', fr, true, true);
  getI18n().addResourceBundle('en', 'mod:grafana', en, true, true);
  await getI18n().changeLanguage('fr');
});

beforeEach(() => {
  admin = true;
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string) => {
    if (url.endsWith('/latest')) return { snapshot };
    if (url.includes('/dashboards')) return { dashboards: [{ uid: 'abc', title: 'Home', folderUid: null, folder: null, tags: [], url: 'http://g/d/abc' }] };
    if (url.endsWith('/folders')) return { folders: [] };
    return { ok: true };
  });
});

describe('module grafana', () => {
  it('affiche l’aperçu : version, alerte et source en panne', async () => {
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace />);
    expect(await screen.findByText('11.4.0')).toBeTruthy();
    expect(screen.getByText('CPU')).toBeTruthy();
    expect(screen.getByText('Loki')).toBeTruthy();
  });

  it('masque l’administration aux non-admins', async () => {
    admin = false;
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace />);
    await screen.findByText('11.4.0');
    expect(screen.queryByRole('tab', { name: 'Administration' })).toBeNull();
  });

  it('ne supprime un tableau de bord qu’après confirmation', async () => {
    const { default: Workspace } = await import('./Workspace');
    render(<Workspace />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Tableaux de bord' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }));
    expect(apiFetch.mock.calls.some(([, o]) => (o as { method?: string } | undefined)?.method === 'DELETE')).toBe(false);
    const confirm = screen.getAllByRole('button', { name: 'Supprimer' });
    fireEvent.click(confirm[confirm.length - 1]!);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/modules/grafana/instances/a/dashboards/abc', expect.objectContaining({ method: 'DELETE' })));
  });
});
