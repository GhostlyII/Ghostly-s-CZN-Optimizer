// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { teamCues } from '@/ui/components/TeamRecommender';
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

describe('Teams page layout (2026-12-03: filters on top)', () => {
  it('Chaos: filters in two stacks on top, the teams below', () => {
    render(<TeamsPage />);
    const top = screen.getByTestId('teams-filters');
    const main = screen.getByTestId('teams-main');
    for (const id of ['boss-card', 'teams-for']) expect(within(screen.getByTestId('teams-filters-left')).getByTestId(id)).toBeInTheDocument();
    for (const id of ['weakness-card', 'options-card', 'include-card']) expect(within(screen.getByTestId('teams-filters-right')).getByTestId(id)).toBeInTheDocument();
    expect(within(main).getByTestId('teams-results')).toBeInTheDocument();
    expect(within(top).queryByTestId('teams-results')).toBeNull();
  });

  it('every found team (no source tag, 5.0.143) shows which of DPS / Heal / Buff-Debuff it covers', async () => {
    const user = userEvent.setup();
    render(<TeamsPage />);
    await user.click(screen.getByTestId('weak-justice'));
    await user.click(screen.getByTestId('find-teams'));
    const picks = await screen.findAllByTestId('team-pick');
    expect(within(screen.getByTestId('teams-main')).getAllByTestId('team-pick').length).toBe(picks.length);
    for (const p of picks) {
      expect(within(p).queryByTestId('team-source')).toBeNull();
      expect(within(p).getAllByTestId('team-role-cue')).toHaveLength(3);
      expect(within(p).getByTestId('team-attr-cue').textContent).toMatch(/^\d\/\d /);
    }
  });

  it('Full-Scale Offensive and Great Rift keep their slots and controls in the same two-column layout', async () => {
    const user = userEvent.setup();
    render(<TeamsPage />);
    await user.click(within(screen.getByTestId('teams-mode')).getByText('Full-Scale Offensive'));
    expect(within(screen.getByTestId('plan-controls')).getByTestId('plan-counter')).toBeInTheDocument();
    expect(within(screen.getByTestId('plan-main')).getByTestId('plan-roster')).toBeInTheDocument();
    expect(within(screen.getByTestId('plan-main')).getByTestId('plan-slot-0-0')).toBeInTheDocument();
  });
});

describe('team cues', () => {
  const team = (roles: string[][], ids: string[]) => ({ roles: roles.map((r, i) => ({ characterId: ids[i], roles: r, detail: [] })) }) as never;
  it('counts members of the recommended attribute and flags a missing role', () => {
    const t = team([['Main DPS'], ['Buff/Debuff'], ['AP']], ['a', 'b', 'c']);
    const attr: Record<string, string> = { a: 'justice', b: 'justice', c: 'void' };
    const cues = teamCues(t, ['justice'], (x) => x.toUpperCase(), (id) => attr[id]);
    expect(cues.attribute).toEqual({ name: 'JUSTICE', matching: 2, size: 3 });
    expect(cues.coverage).toEqual([
      { label: 'DPS', has: true },
      { label: 'Heal', has: false },
      { label: 'Buff/Debuff', has: true },
    ]);
  });
  it('shows no attribute cue for All attributes or several weaknesses', () => {
    const t = team([['Main DPS']], ['a']);
    expect(teamCues(t, ['all'], String, () => 'void').attribute).toBeNull();
    expect(teamCues(t, ['void', 'justice'], String, () => 'void').attribute).toBeNull();
  });
});
