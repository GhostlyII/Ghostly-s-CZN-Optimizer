// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { TeamsPage } from '@/ui/pages/TeamsPage';

const gd = bundledGameData();

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  localStorage.clear();
  const account = emptyAccount();
  for (const c of gd.characters) account.characters[c.id] = { ...(account.characters[c.id] ?? {}), owned: true } as never;
  act(() => useApp.setState({ gd, account }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('FX-R1 teams grid: "Use this team..." sits inside each card', () => {
  it('one weakness: every team card holds its own Use this team control', async () => {
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('find-teams'));
    const picks = await screen.findAllByTestId('team-pick');
    expect(picks.length).toBeGreaterThan(1);
    for (const p of picks) {
      const sel = within(p).getByTestId('team-copy-to');
      expect(sel).toHaveAttribute('placeholder', 'Use this team…');
    }
    expect(screen.getAllByTestId('team-copy-to').length).toBe(picks.length);
  });

  it('several weaknesses: grid of per-weakness groups, each card has its control, none outside a card', async () => {
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('weak-order'));
    await userEvent.click(screen.getByTestId('find-teams'));
    const grid = await screen.findByTestId('team-grid');
    expect(grid.querySelectorAll('.team-weakness-group').length).toBe(2);
    const picks = within(grid).getAllByTestId('team-pick');
    for (const p of picks) expect(within(p).getByTestId('team-copy-to')).toBeTruthy();
    const controls = within(grid).getAllByTestId('team-copy-to');
    expect(controls.length).toBe(picks.length);
    for (const c of controls) expect(c.closest('[data-testid="team-pick"]')).not.toBeNull();
  });
});
