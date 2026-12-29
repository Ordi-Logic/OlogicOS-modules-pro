import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getI18n } from 'react-i18next';
import fr from '../locales/fr.json';
import Workspace from './Workspace';

vi.mock('@ologicos/sdk', async (orig) => ({
  ...(await orig<typeof import('@ologicos/sdk')>()),
  useAuthRole: () => true,
  useInstances: (id: string) => ({ data: id === 'ups' ? [{ id: 'u1', name: 'Rack' }] : id === 'linux-host-monitor' ? [{ id: 'lx', name: 'Hôte' }] : [] }),
}));

beforeAll(async () => {
  await import('@ologicos/sdk');
  const i18n = getI18n();
  i18n.addResourceBundle('fr', 'mod:ups', fr, true, true);
  await i18n.changeLanguage('fr');
});
afterEach(() => vi.unstubAllGlobals());

const PLAN = { armed: false, armedBy: null, triggers: { onBatterySec: 300, runtimeBelowSec: null, chargeBelow: null, lowBattery: true }, wake: { enabled: true, minCharge: 30, stableSec: 300 }, steps: [] };

describe('Onduleur : plan', () => {
  it('affiche l\'état, puis ajoute une étape avec une machine et l\'enregistre', async () => {
    const puts: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'PUT') puts.push(JSON.parse(String(init.body)));
      const body = url.endsWith('/status') ? { reading: { onBattery: false, charge: 97, runtimeSec: 1800, load: 20, model: 'T' }, onBattery: false, lost: false, run: null, samples: [] } : PLAN;
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }));
    render(<Workspace />);
    expect(await screen.findByText('97 %')).toBeTruthy();
    expect(screen.getByTestId('armed-state').textContent).toContain('désarmé');
    fireEvent.click(await screen.findByText('Ajouter une étape'));
    fireEvent.change(screen.getByLabelText('Instance'), { target: { value: 'lx' } });
    fireEvent.click(screen.getByText('Ajouter à l\'étape'));
    fireEvent.click(screen.getByText('Enregistrer le plan'));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({ steps: [{ timeoutSec: 180, targets: [{ kind: 'linux', instanceId: 'lx', label: 'Hôte', confirmName: 'Hôte' }] }] });
  });
});
