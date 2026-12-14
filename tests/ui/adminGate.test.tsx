// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GuidedEquipDialog } from '@/ui/components/GuidedEquip';
import { DashboardNext } from '@/ui/components/DashboardNext';
import { ADMIN_TIP } from '@/ui/components/AdminGate';
import { useApp } from '@/state/store';
import { forgetGameWindow, rememberGameWindow } from '@/state/helperPause';

/** The app's own elevation, and the game window a run picked earlier (`game`: its elevation, or null when no run has picked it). */
const stub = (elevated: boolean, game: string | null = 'yes') => {
  (window as unknown as { czno: unknown }).czno = {
    scan: {
      selfElevated: async () => ({ ok: true, result: elevated ? 'yes' : 'no' }),
      restartAsAdmin: async () => ({ ok: true }),
      window: async () => ({ ok: true, result: { hwnd: '1', exists: true, elevated: game ?? 'unknown' } }),
    },
  };
  act(() => {
    useApp.setState({ appInfo: { elevated } as never });
    forgetGameWindow();
    if (game) rememberGameWindow({ hwnd: '1', process: 'game.exe', elevated: game });
  });
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  delete (window as unknown as { czno?: unknown }).czno;
  act(() => {
    useApp.setState({ appInfo: null });
    forgetGameWindow();
  });
});

describe('click-into-game buttons are greyed out only when the game is administrator and the app is not (5.0.119)', () => {
  it('Equip for me and Check in game are disabled, with one Restart as administrator button', async () => {
    stub(false);
    render(<GuidedEquipDialog characterId="olga" pieces={{}} onClose={() => {}} />);
    await act(async () => undefined);
    expect(screen.getByTestId('equip-for-me-start')).toBeDisabled();
    expect(screen.getByTestId('equip-for-me-start')).toHaveAttribute('title', ADMIN_TIP);
    expect(screen.getByTestId('guided-check')).toBeDisabled();
    expect(screen.getAllByTestId('equip-restart-admin')).toHaveLength(1);
  });

  it('as administrator nothing is greyed for that reason and no restart button shows', async () => {
    stub(true);
    render(<GuidedEquipDialog characterId="olga" pieces={{}} onClose={() => {}} />);
    await act(async () => undefined);
    expect(screen.getByTestId('guided-check')).not.toBeDisabled();
    expect(screen.queryByTestId('equip-restart-admin')).toBeNull();
  });

  it('the Dashboard Mark in game button is greyed and offers the restart', () => {
    stub(false);
    render(<DashboardNext />);
    expect(screen.getByTestId('dash-quick-mark')).toBeDisabled();
    expect(screen.getByTestId('dash-quick-admin')).toBeInTheDocument();
    expect(screen.getByTestId('dash-quick-watch')).not.toBeDisabled();
  });

  it('a game that is not administrator blocks nothing, and neither does a game that no run has found yet', async () => {
    stub(false, 'no');
    render(<DashboardNext />);
    expect(screen.getByTestId('dash-quick-mark')).not.toBeDisabled();
    expect(screen.queryByTestId('dash-quick-admin')).toBeNull();
    cleanup();
    stub(false, null);
    render(<DashboardNext />);
    expect(screen.getByTestId('dash-quick-mark')).not.toBeDisabled();
  });

  it('Windows not saying counts as administrator, as the runs treat it', () => {
    stub(false, 'unknown');
    render(<DashboardNext />);
    expect(screen.getByTestId('dash-quick-mark')).toBeDisabled();
  });

  it('with unknown app info (browser or not loaded yet) nothing is blocked', () => {
    act(() => useApp.setState({ appInfo: null }));
    render(<DashboardNext />);
    expect(screen.getByTestId('dash-quick-mark')).not.toBeDisabled();
    expect(screen.queryByTestId('dash-quick-admin')).toBeNull();
  });
});
