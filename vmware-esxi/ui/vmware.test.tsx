import { ConfirmDialog } from '@ologicos/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import en from '../locales/en.json';
import CreateVmDialog from './components/CreateVmDialog';
import type { Host } from './useVmware';

const apiFetch = vi.fn();
vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
  useAuthRole: () => true,
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:vmware-esxi', fr, true, true);
  i18n.addResourceBundle('en', 'mod:vmware-esxi', en, true, true);
  await i18n.changeLanguage('fr');
});

const options = { datastores: [{ id: 'ds-1', name: 'ds1', freeB: 1000 }], networks: ['VM Network'], guestIds: ['otherGuest64'], adapters: ['vmxnet3'], diskModes: ['thin'] };
const hosts = [{ id: 'ha-host', name: 'esxi1', connection: 'connected' }] as unknown as Host[];

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (url.endsWith('/create-options')) return options;
    if (url.endsWith('/isos')) return { isos: ['[ds1] iso/debian.iso'] };
    if (init?.method === 'POST') return {};
    return {};
  });
});

describe('VMware : création et confirmation', () => {
  it('crée une VM avec les valeurs proposées par l\'hôte', async () => {
    render(<CreateVmDialog instanceId="a" hosts={hosts} onClose={() => undefined} onDone={() => undefined} />);
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: '[ds1] iso/debian.iso' })).toBeTruthy());
    const submit = within(dialog).getByRole('button', { name: 'Créer' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Nom de la VM'), { target: { value: 'web' } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Machine créée'));
    const [url, init] = apiFetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(url).toBe('/api/modules/vmware-esxi/instances/a/vms');
    expect(init.json).toMatchObject({ name: 'web', host: 'ha-host', datastore: 'ds-1', network: 'VM Network', cpus: 2, memoryMiB: 2048, diskGiB: 20 });
  });

  it('exige le nom exact avant une suppression', () => {
    const confirm = vi.fn();
    render(<ConfirmDialog title="t" warning="w" confirmLabel="Supprimer" expect="web" expectName="Nom de confirmation" onConfirm={confirm} onCancel={() => undefined} />);
    const button = screen.getByRole('button', { name: 'Supprimer' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Nom de confirmation'), { target: { value: 'web' } });
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalled();
  });
});
