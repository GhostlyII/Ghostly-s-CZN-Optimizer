// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { communitySources } from '@/domain/communitySources';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { DataPage } from '@/ui/pages/DataPage';
import { SettingsPage } from '@/ui/pages/SettingsPage';

afterEach(() => {
  cleanup();
  delete window.czno;
  localStorage.removeItem('czno.data.tab');
});
beforeEach(async () => {
  await useApp.getState().init(new MemoryStorageAdapter());
  useUi.setState({ toasts: [], confirmReq: null, page: 'data' });
});

describe('GB-C4 Community Sources (opt-in)', () => {
  it('lists the three sources with their offers and credit', () => {
    expect(communitySources.map((s) => s.id)).toEqual(['sproot-sheet', 'prydwen-character-pages', 'cznmetadecks']);
    for (const s of communitySources) {
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.offers.length).toBeGreaterThan(0);
      expect(s.credit.length).toBeGreaterThan(0);
    }
  });

  it('is off by default: the Sources tab shows no community section', async () => {
    expect(useApp.getState().account.settings.showCommunitySources).toBeUndefined();
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Sources' }));
    expect(screen.queryByTestId('community-sources')).toBeNull();
  });

  it('the Settings switch turns it on, and the section then lists each source with offers, credit and a link that opens in the system browser on click only', async () => {
    const { unmount } = render(<SettingsPage />);
    const toggle = screen.getByTestId('settings-community-sources');
    await userEvent.click(toggle);
    expect(useApp.getState().account.settings.showCommunitySources).toBe(true);
    unmount();
    const openExternal = vi.fn(async () => undefined);
    window.czno = { app: { openExternal } } as unknown as NonNullable<Window['czno']>;
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Sources' }));
    const section = screen.getByTestId('community-sources');
    for (const s of communitySources) {
      const row = within(section).getByTestId(`community-source-${s.id}`);
      expect(row).toHaveTextContent(s.name);
      expect(row).toHaveTextContent(s.credit);
      for (const o of s.offers) expect(row).toHaveTextContent(o);
    }
    expect(openExternal).not.toHaveBeenCalled(); // nothing is opened or fetched until a click
    await userEvent.click(within(within(section).getByTestId('community-source-cznmetadecks')).getByText('Open in browser'));
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith(communitySources.find((s) => s.id === 'cznmetadecks')!.url);
  });

  it('switching it off hides the section again', async () => {
    act(() => useApp.getState().updateSettings({ showCommunitySources: true }));
    act(() => useApp.getState().updateSettings({ showCommunitySources: false }));
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Sources' }));
    expect(screen.queryByTestId('community-sources')).toBeNull();
  });
});
