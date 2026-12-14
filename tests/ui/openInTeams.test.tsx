// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { TeamRecommender } from '@/ui/components/TeamRecommender';

const gd = bundledGameData();
beforeEach(() => {
  try { localStorage.setItem('czn.teams.boss', 'no-such-boss'); } catch { /* ignore */ }
  const account = emptyAccount();
  for (const c of gd.characters) account.characters[c.id] = { ...(account.characters[c.id] ?? {}), owned: true } as never;
  act(() => useApp.setState({ gd, account }));
});
afterEach(() => { cleanup(); act(() => useUi.setState({ teamsFocus: null })); });

describe('Open in Teams (5.0.123)', () => {
  it('starts clean for the character: no boss, no weakness, its teams shown, a reset note, the roster cell lit', () => {
    const id = gd.characters[0].id;
    act(() => useUi.setState({ teamsFocus: id }));
    render(<TeamRecommender />);
    expect(screen.getByTestId('teams-for-reset-note')).toBeInTheDocument();
    expect(screen.queryByTestId('boss-clear')).toBeNull();
    expect(screen.getByTestId('teams-for-select')).toHaveAttribute('data-value', id);
    expect(screen.getByTestId(`roster-${id}`).className).toMatch(/roster-focus/);
  });
});
