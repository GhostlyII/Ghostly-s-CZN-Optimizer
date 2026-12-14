// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickSearch, searchOptionLabels } from '../helpers/searchSelect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { SaveDataCard } from '@/ui/components/SaveDataCard';
import { StatsTable } from '@/ui/components/BuildPanel';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { shortGoalNote } from '@/ui/goalNote';
import goalsJson from '@data/game/stat-goals.json';

beforeEach(async () => {
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

const saves = [
  { id: 'a', name: 'Main', score: 66100, favorite: 3, locked: true, relics: [{ id: 'eq_nih_004', star: 5 }], slots: [1] },
  { id: 'b', name: '', score: 70000, favorite: 0, locked: false, relics: [{ id: 'eq_dll_009', star: 5 }], slots: [] },
];

describe('5.0.133 calmer goal notes', () => {
  it('shortens every goal note to its first sentence and flags the very high upper limits', () => {
    const notes = goalsJson.goals.map((g) => `Potential 7 stat goal (${g.default === 'off' ? 'optional, for S' : 'for A'}). ${g.note}`);
    for (const n of notes) {
      const short = shortGoalNote(n);
      expect(short.length).toBeGreaterThan(10);
      expect(short.length).toBeLessThan(130);
      expect(short).not.toMatch(/Game text/);
    }
    expect(shortGoalNote('Potential 7 stat goal (for A). Potential 7 threshold 300 (A rank). Game text: "If Nine\'s Defense is 300 or higher."')).toBe('Potential 7 threshold 300 (A rank).');
    expect(shortGoalNote('Potential 7 stat goal (optional, for S). Potential 7 bonus is full at 1100 (S rank). This upper limit is very high; few builds reach it.')).toBe('Potential 7 bonus is full at 1100 (S rank). Very high: few builds reach it.');
    // An old saved note with nothing after the label gives an empty line (no dangling separator).
    expect(shortGoalNote('Prydwen stat goal.')).toBe('');
  });
});

describe('5.0.133 Save Data relics card', () => {
  it('shows the default save (favorite first), its relics and what they add; a pick changes it', async () => {
    const user = userEvent.setup();
    act(() => useApp.getState().updateCharacter('nine', { owned: true, saveData: saves }));
    render(<SaveDataCard characterId="nine" />);
    expect(screen.getByTestId('savedata-source')).toHaveTextContent('Main (66,100), the default (favorite mark 1 first, then score)');
    expect(screen.getByTestId('savedata-relics')).toHaveTextContent(/Contaminated Helmet.*5\/5★.*Before combat: \+\d+ Defense, \+12% Defense, \+6% Health/);
    const options = await searchOptionLabels(screen.getByTestId('savedata-pick'));
    await user.keyboard('{Escape}');
    expect(options[1]).toMatch(/^★★★ · Main \(66,100\) · locked · Contaminated Helmet$/);
    expect(options[2]).toMatch(/^Save 2 \(70,000\) · Corrupted Core$/);
    expect(options).not.toContain('Relics entered by hand');
    await pickSearch(screen.getByTestId('savedata-pick'), 'b');
    expect(useApp.getState().account.characters.nine.saveDataPick).toBe('b');
    expect(screen.getByTestId('savedata-source')).toHaveTextContent(/^Save 2 \(70,000\)$/);
    await pickSearch(screen.getByTestId('savedata-pick'), 'none');
    expect(screen.getByTestId('savedata-empty')).toHaveTextContent('No relics count right now.');
    expect(screen.queryByTestId('savedata-manual')).toBeNull();
  });

  it('in the Optimizer: relics entered by hand count when nothing is synced (each slot edits inline)', async () => {
    const user = userEvent.setup();
    render(<SaveDataCard characterId="nine" manual />);
    expect(screen.getByTestId('savedata-empty-manual')).toHaveTextContent('No Save Data synced. Add a relic to each slot');
    // Three slot cards; the Add/Change button opens the editor in that card (a search box and the stars), no second list.
    expect(screen.getAllByTestId(/^savedata-slot-/)).toHaveLength(3);
    expect(screen.queryByTestId('savedata-manual-armor')).toBeNull();
    await user.click(screen.getByTestId('savedata-change-armor'));
    const search = screen.getByTestId('savedata-manual-armor');
    await user.click(search);
    await user.type(search, 'Contaminated');
    await user.click(await screen.findByRole('option', { name: /Contaminated Helmet/ }));
    expect(useApp.getState().account.characters.nine.manualRelics).toEqual([{ id: 'eq_nih_004', star: 5 }]);
    // Nothing was synced, so there was no save to switch away from: the choice stays on Default.
    expect(useApp.getState().account.characters.nine.saveDataPick ?? '').toBe('');
    await user.selectOptions(screen.getByTestId('savedata-manual-star-armor'), '3');
    expect(useApp.getState().account.characters.nine.manualRelics).toEqual([{ id: 'eq_nih_004', star: 3 }]);
    expect(screen.getByTestId('savedata-source')).toHaveTextContent('Relics entered by hand');
    expect(screen.getByTestId('savedata-relics')).toHaveTextContent(/Contaminated Helmet.*3\/5★/);
    // The clear button takes the relic out again.
    await user.click(screen.getByRole('button', { name: 'Clear Armor relic' }));
    expect(useApp.getState().account.characters.nine.manualRelics).toEqual([]);
    // Sortie and Joint pieces are not offered.
    await user.click(screen.getByTestId('savedata-change-weapon'));
    await user.click(screen.getByTestId('savedata-manual-weapon'));
    expect(screen.getAllByRole('option').length).toBeGreaterThan(20);
  });

  it('a slot that holds a hidden (tutorial) relic still offers it, so Change shows it selected', async () => {
    const user = userEvent.setup();
    act(() => useApp.getState().updateCharacter('nine', { manualRelics: [{ id: 'eq_tut_001', star: 5 }] }));
    render(<SaveDataCard characterId="nine" manual />);
    await user.click(screen.getByTestId('savedata-change-armor'));
    const search = screen.getByTestId('savedata-manual-armor');
    expect(search).toHaveAttribute('data-value', 'eq_tut_001');
    await user.click(search);
    expect(await screen.findByRole('option', { name: /Light Combat Suit/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('the stats table gets a Before combat column only while relics count', () => {
    const gd = useApp.getState().gd;
    const settings = useApp.getState().account.settings;
    const st = { ...defaultCharacterState(gd, 'nine'), saveData: saves };
    const stats = computeBuildStats(gd, prepareCharacter(gd, 'nine', st, settings), []);
    const { rerender } = render(<StatsTable stats={stats} attribute="order" constraints={[{ stat: 'def', min: 300, basis: 'screen' }]} />);
    expect(screen.getByTestId('stats-precombat-head')).toHaveTextContent('Before combat');
    expect(Number(screen.getByTestId('precombat-def').textContent)).toBeGreaterThan(stats.screen.def.total);
    expect(screen.getByTestId('stat-goal-def').getAttribute('title')).toMatch(/^Before combat stat goal ≥ 300/);
    const plain = computeBuildStats(gd, prepareCharacter(gd, 'nine', undefined, settings), []);
    rerender(<StatsTable stats={plain} attribute="order" />);
    expect(screen.queryByTestId('stats-precombat-head')).toBeNull();
  });
});
