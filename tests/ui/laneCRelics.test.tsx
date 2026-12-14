// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { relicData } from '@/domain/relics/relics';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { buildRoleOf } from '@/domain/relics/advisor';
import { relicPickIdsByPiece } from '@/domain/relics/rosterPicks';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';

const gd = bundledGameData();

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
});
afterEach(() => cleanup());

describe('Lane C Q34: Relics page compare and roster filter', () => {
  it('compares up to four pieces of one slot side by side, refuses a fifth or another slot, and clears', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    const cards = screen.getAllByTestId(/^relic-eq_/);
    const ids = cards.map((c) => c.getAttribute('data-testid')!.replace('relic-', ''));
    const slotOf = (id: string) => relicData.items.find((i) => i.id === id)!.slot;
    const slot = slotOf(ids[0]);
    const same = ids.filter((id) => slotOf(id) === slot);
    const other = ids.find((id) => slotOf(id) !== slot)!;
    expect(screen.queryByTestId('relic-compare')).toBeNull();
    await user.click(screen.getByTestId(`relic-compare-${same[0]}`));
    expect(screen.getByTestId('relic-compare-add')).toBeInTheDocument(); // 5.0.125: an explicit Add area while fewer than 4 pieces
    await user.click(screen.getByTestId(`relic-compare-${same[1]}`));
    const table = screen.getByTestId('relic-compare-table');
    expect(within(table).getByTestId('relic-compare-row-effects')).toBeInTheDocument();
    expect(within(table).getByTestId('relic-compare-col-1')).toBeInTheDocument();
    // Another slot is refused, nothing changes.
    await user.click(screen.getByTestId(`relic-compare-${other}`));
    expect(screen.getByTestId(`relic-compare-${other}`)).toHaveAttribute('aria-pressed', 'false');
    // Up to four; a fifth is refused and nobody is dropped.
    for (const id of same.slice(2, 5)) await user.click(screen.getByTestId(`relic-compare-${id}`));
    expect(screen.getByTestId('relic-compare-table').querySelectorAll('[data-testid^="relic-compare-col-"]').length).toBe(Math.min(4, same.length));
    if (same.length > 4) {
      await user.click(screen.getByTestId(`relic-compare-${same[4]}`));
      expect(screen.getByTestId(`relic-compare-${same[4]}`)).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByTestId(`relic-compare-${same[0]}`)).toHaveAttribute('aria-pressed', 'true');
    }
    // The X removes one; damage rows are always listed.
    await user.click(screen.getByTestId('relic-compare-x-0'));
    expect(screen.getByTestId(`relic-compare-${same[0]}`)).toHaveAttribute('aria-pressed', 'false');
    for (const k of ['normal', 'crit', 'weakness', 'weaknessCrit']) expect(screen.getByTestId(`relic-damage-${k}`)).toBeInTheDocument();
    await user.click(screen.getByTestId('relic-compare-clear'));
    expect(screen.queryByTestId('relic-compare')).toBeNull();
  });

  it('"Suggested for my roster" shows only pieces suggested for owned characters, and nothing until one is owned', async () => {
    const user = userEvent.setup();
    const account = useApp.getState().account;
    const picks = relicPickIdsByPiece((id) => gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, {}, (id) => buildRoleOf(gd, account, id));
    render(<RelicsPage />);
    // 1.0: the owner is a character who picks a piece the page lists (the first pick in the map need not be on the page's default list).
    const listed = new Set(screen.getAllByTestId(/^relic-eq_/).map((c) => c.getAttribute('data-testid')!.replace('relic-', '')));
    const owner = [...picks.entries()].find(([id]) => listed.has(id))![1][0];
    const before = screen.getAllByTestId(/^relic-eq_/).length;
    await user.click(screen.getByTestId('relic-roster-filter'));
    expect(screen.queryAllByTestId(/^relic-eq_/)).toHaveLength(0);
    expect(screen.getByText(/Mark the characters you own/)).toBeInTheDocument();
    act(() => useApp.getState().updateCharacter(owner, { owned: true }));
    const shown = screen.getAllByTestId(/^relic-eq_/);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThanOrEqual(before);
    for (const card of shown) expect(picks.get(card.getAttribute('data-testid')!.replace('relic-', ''))).toContain(owner);
    await user.click(screen.getByTestId('relic-clear'));
    expect(screen.getAllByTestId(/^relic-eq_/)).toHaveLength(before);
  });
});
