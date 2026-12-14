// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { TeamsPage } from '@/ui/pages/TeamsPage';
import { pickSearch } from '../helpers/searchSelect';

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
const names = (el: HTMLElement) => [...el.querySelectorAll('.team-member .ellipsis')].map((n) => n.textContent);

describe('Teams: include, show more (Chaos)', () => {
  it('every found team has the included character; chips can be removed', async () => {
    render(<TeamsPage />);
    await pickSearch(screen.getByTestId('team-include-select'), 'tiphera');
    expect(screen.getByTestId('team-include-chip-tiphera')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('find-teams'));
    const picks = await screen.findAllByTestId('team-pick');
    for (const p of picks) expect(names(p)).toContain(gd.characterById.tiphera.name);
    await userEvent.click(screen.getByTestId('team-include-chip-tiphera'));
    expect(screen.queryByTestId('team-include-chip-tiphera')).toBeNull();
  });

  it('Show 4 more teams adds four different teams under the list', async () => {
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('find-teams'));
    const before = (await screen.findAllByTestId('team-pick')).map((p) => names(p).join());
    await userEvent.click(screen.getByTestId('team-more-void'));
    const after = screen.getAllByTestId('team-pick').map((p) => names(p).join());
    expect(after.length).toBe(before.length + 4);
    expect(new Set(after).size).toBe(after.length);
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it('several weaknesses: a Show more button under each column', async () => {
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('weak-order'));
    await userEvent.click(screen.getByTestId('find-teams'));
    await screen.findByTestId('team-grid');
    const grid = screen.getByTestId('team-grid');
    const before = within(grid).getAllByTestId('team-pick').length;
    await userEvent.click(screen.getByTestId('team-more-order'));
    expect(within(grid).getAllByTestId('team-pick').length).toBe(before + 4);
  });
});

describe('Teams: review fixes', () => {
  it('Chaos: an include character with no recommended team shows the include note, not "No team possible"', async () => {
    render(<TeamsPage />);
    // A support is never the main DPS; with only it owned plus nobody else, no team can have it.
    act(() => {
      const account = emptyAccount();
      account.characters.tiphera = { ...(account.characters.tiphera ?? {}), owned: true } as never;
      useApp.setState({ gd, account });
    });
    await pickSearch(screen.getByTestId('team-include-select'), 'tiphera');
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('find-teams'));
    expect(await screen.findByTestId('include-note-empty')).toHaveTextContent(`No recommended team has ${gd.characterById.tiphera.name}; showing the closest teams`);
    expect(screen.queryByText('No team possible')).toBeNull();
  });

  it('Show more with "across all rows" on never repeats a character across columns', async () => {
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('weak-void'));
    await userEvent.click(screen.getByTestId('weak-order'));
    await userEvent.click(screen.getByTestId('no-shared'));
    await userEvent.click(screen.getByTestId('no-shared-all'));
    await userEvent.click(screen.getByTestId('find-teams'));
    await screen.findByTestId('team-grid');
    await userEvent.click(screen.getByTestId('team-more-void'));
    await userEvent.click(screen.getByTestId('team-more-order'));
    const all = screen.getAllByTestId('team-pick').flatMap((p) => names(p));
    expect(new Set(all).size).toBe(all.length);
  });

  it('a lock follows its character when the character moves to another team', async () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('plan-suggest'));
    const lead = screen.getByTestId('plan-slot-0-0').getAttribute('aria-label')!.split(',')[0];
    await userEvent.click(within(screen.getByTestId('plan-slot-0-0')).getByTestId('plan-lock'));
    const id = gd.characters.find((c) => c.name === lead)!.id;
    // Move it onto an empty slot elsewhere by removing and re-placing is not a move; drop onto another slot is.
    await userEvent.click(within(screen.getByTestId('plan-slot-1-0')).getByTestId('plan-remove'));
    const { fireEvent } = await import('@testing-library/react');
    const data = new Map<string, string>([['text/x-czno-character', id]]);
    fireEvent.drop(screen.getByTestId('plan-slot-1-0'), { dataTransfer: { getData: (k: string) => data.get(k) ?? '' } });
    expect(within(screen.getByTestId('plan-slot-1-0')).getByTestId('plan-lock')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryAllByTestId('plan-lock').filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });

  it('Fill teams says so when placed characters fit no recommended team', async () => {
    localStorage.setItem('czno.teamsMode', 'rift');
    const account = emptyAccount();
    for (const id of ['tiphera', 'orlea', 'nia']) account.characters[id] = { ...(account.characters[id] ?? {}), owned: true } as never;
    act(() => useApp.setState({ gd, account }));
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('plan-slot-0-0'));
    await userEvent.click(screen.getByTestId('plan-char-tiphera'));
    await userEvent.click(screen.getByTestId('plan-suggest'));
    expect(screen.getByTestId('plan-note-empty')).toHaveTextContent(`No recommended team has ${gd.characterById.tiphera.name}; empty slots left`);
  });
});

describe('Teams: Full-Scale Offensive locks and new teams', () => {
  it('lock toggle is saved in the plan data; Suggest new team keeps a locked character and the layout classes are set', async () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('plan-suggest'));
    const slot = screen.getByTestId('plan-slot-0-0');
    const lead = slot.getAttribute('aria-label')!.split(',')[0];
    const lock = within(slot).getByTestId('plan-lock');
    expect(lock).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(lock);
    expect(within(screen.getByTestId('plan-slot-0-0')).getByTestId('plan-lock')).toHaveAttribute('aria-pressed', 'true');
    expect(Object.values(useApp.getState().account.settings.modePlanLocks ?? {})[0]).toHaveLength(1);
    expect(within(screen.getByTestId('plan-slot-0-0')).getByTestId('plan-lock')).toHaveAccessibleName(`Lock ${lead}`);
    await userEvent.click(screen.getByTestId('plan-new-0'));
    expect(screen.getByTestId('plan-slot-0-0').getAttribute('aria-label')!.split(',')[0]).toBe(lead);
    // Nobody in two teams.
    expect(screen.queryByTestId('plan-repeats')).toBeNull();
    // Copy menus never outgrow their card.
    for (const sel of document.querySelectorAll('[data-testid^="plan-copy-"]')) expect(sel.closest('.team-copy-select')).not.toBeNull();
  });

  it('Fill teams keeps what is placed and the include character lands in a team', async () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    render(<TeamsPage />);
    await pickSearch(screen.getByTestId('plan-include-select'), 'tiphera');
    await userEvent.click(screen.getByTestId('plan-suggest'));
    const labels = screen.getAllByTestId(/^plan-slot-/).map((s) => s.getAttribute('aria-label')!.split(',')[0]);
    expect(labels).toContain(gd.characterById.tiphera.name);
    expect(new Set(labels.filter((n) => !n.startsWith('Empty'))).size).toBe(labels.filter((n) => !n.startsWith('Empty')).length);
  });
});
