// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { CharactersPage } from '@/ui/pages/CharactersPage';

const gd = bundledGameData();

function setup(gear: string[] = ['adelheid', 'blazebell'], owned: string[] = []) {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 120, seed: 7, levels: 'max' });
  act(() => useApp.setState({ gd, account }));
  act(() => {
    for (const cid of [...gear, ...owned]) useApp.getState().updateCharacter(cid, { owned: true });
    for (const cid of gear) {
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) useApp.getState().equip(cid, f.id);
      }
    }
  });
}
const rowIds = () => [...document.querySelectorAll<HTMLElement>('[data-row-id]')].map((r) => r.dataset.rowId!);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('czno.charactersView', 'list');
  act(() => useUi.setState({ page: 'characters', characterId: null, pickFor: null }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Characters list: the priority list (CH2, CH3, CH9)', () => {
  it('has a legend, a grade and build-rank % column, and a class icon beside the name', () => {
    setup();
    render(<CharactersPage />);
    expect(screen.getByTestId('list-legend')).toHaveTextContent('build locked');
    const rank = screen.getByTestId('row-rank-adelheid');
    expect(rank.querySelector('[data-testid="build-rank"]')).toBeTruthy();
    expect(rank.textContent).toMatch(/\d+%/);
    const row = screen.getByTestId('char-row-adelheid');
    expect(row.querySelector('.char-row-name .class-icon, .char-row-name .nowrap')).toBeTruthy();
    // a character without gear has an empty grade column, not a made-up grade
    expect(screen.getByTestId('row-rank-amir').textContent).toBe('');
  });

  it('switches to compact rows and remembers it', async () => {
    const user = userEvent.setup();
    setup();
    render(<CharactersPage />);
    const view = screen.getByTestId('char-list-view');
    expect(view).not.toHaveClass('dense');
    await user.click(screen.getByTestId('list-density'));
    expect(view).toHaveClass('dense');
    expect(localStorage.getItem('czno.charListDense')).toBe('true');
    cleanup();
    render(<CharactersPage />);
    expect(screen.getByTestId('char-list-view')).toHaveClass('dense');
    expect(screen.getByTestId('char-list-view')).toHaveClass('clv-stretch'); // 2026-12-12: list column as tall as the showcase, scrolls inside
  });

  it('moves the selected row with the Up and Down keys, and leaves the keys alone inside a field', () => {
    setup();
    render(<CharactersPage />);
    const ids = rowIds();
    expect(screen.getByTestId(`char-row-${ids[0]}`)).toHaveClass('active');
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByTestId(`char-row-${ids[1]}`)).toHaveClass('active');
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.getByTestId(`char-row-${ids[2]}`)).toHaveClass('active');
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(screen.getByTestId(`char-row-${ids[1]}`)).toHaveClass('active');
    fireEvent.keyDown(screen.getByTestId('char-search'), { key: 'ArrowDown' });
    expect(screen.getByTestId(`char-row-${ids[1]}`)).toHaveClass('active');
    for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(screen.getByTestId(`char-row-${ids[0]}`)).toHaveClass('active');
  });
});

describe('Characters: filters and sort (CH4, CH12)', () => {
  it('shows owned / all counts on the Faction and Class chips, multi-select, and saved presets', async () => {
    const user = userEvent.setup();
    setup(['adelheid'], ['blazebell']);
    render(<CharactersPage />);
    const chipText = (id: string) => screen.getByTestId(id).textContent ?? '';
    const classOf = (cls: string) => gd.characters.filter((c) => c.class === cls).length;
    const cls = gd.characters.find((c) => c.id === 'adelheid')!.class;
    expect(chipText(`chip-class-${cls}`)).toMatch(new RegExp(`\\d+/${classOf(cls)}$`));
    // two Faction chips together show characters of either
    const attrs = [...new Set(gd.characters.map((c) => c.attribute))].slice(0, 2);
    for (const a of attrs) await user.click(screen.getByTestId(`chip-attr-${a}`));
    const expected = gd.characters.filter((c) => attrs.includes(c.attribute)).length;
    expect(rowIds()).toHaveLength(expected);
    // a preset needs an active filter and a name; it restores the filter after clearing
    const save = screen.getByTestId('char-preset-save');
    expect(save).toBeDisabled();
    await user.type(screen.getByTestId('char-preset-name'), 'Two factions');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(screen.getAllByTestId('char-preset')).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('czno.charFilterPresets')!)).toHaveLength(1);
    await user.click(screen.getByTestId('clear-char-filters'));
    expect(rowIds().length).toBe(gd.characters.length);
    await user.click(within(screen.getByTestId('char-preset')).getByRole('button', { name: 'Two factions' }));
    expect(rowIds()).toHaveLength(expected);
    await user.click(within(screen.getByTestId('char-preset')).getByRole('button', { name: /Delete preset/ }));
    expect(screen.queryAllByTestId('char-preset')).toHaveLength(0);
  });

  it('remembers the sort and offers "needs attention": owned without a build first (CH12)', async () => {
    const user = userEvent.setup();
    localStorage.setItem('czno.charactersView', 'grid');
    setup(['adelheid'], ['blazebell']);
    render(<CharactersPage />);
    await user.selectOptions(screen.getByTestId('char-sort'), 'attention');
    expect(localStorage.getItem('czno.charactersSort')).toBe('"attention"');
    const order = [...document.querySelectorAll<HTMLElement>('[data-testid^="char-card-"]')].map((c) => c.dataset.testid!.replace('char-card-', ''));
    // blazebell is owned with no pieces (score 4); adelheid is geared with 6 pieces (0); the unowned score 0 and follow by name
    expect(order[0]).toBe('blazebell');
    cleanup();
    render(<CharactersPage />);
    expect((screen.getByTestId('char-sort') as HTMLSelectElement).value).toBe('attention');
  });
});

describe('Characters list: details (CH5, CH7, CH8, CH10)', () => {
  it('keeps the picture options behind a Picture button and closes them again (CH5)', async () => {
    const user = userEvent.setup();
    setup();
    render(<CharactersPage />);
    expect(screen.queryByTestId('list-picture-controls')).toBeNull();
    await user.click(screen.getByTestId('list-picture-toggle'));
    expect(screen.getByTestId('list-picture-controls')).toBeInTheDocument();
    await user.click(screen.getByTestId('list-picture-toggle'));
    expect(screen.queryByTestId('list-picture-controls')).toBeNull();
  });

  it('shows "Your picture" as a normal labelled toolbar button that opens the picker, with a remove x once a picture is set (the owner, 2026-11-23)', async () => {
    const user = userEvent.setup();
    const openImages = vi.fn(async () => ({ canceled: true, files: [] }));
    (window as unknown as { czno: unknown }).czno = { files: { openImages }, portraits: { set: vi.fn(), remove: vi.fn(async () => undefined) } };
    try {
      setup();
      render(<CharactersPage />);
      await user.click(screen.getByTestId('list-picture-toggle'));
      const btn = screen.getByTestId('list-your-picture');
      expect(btn.tagName).toBe('BUTTON');
      expect(btn).toHaveClass('btn', 'sm');
      expect(btn).toHaveTextContent('Your picture');
      expect(screen.queryByTestId('portrait-reset')).toBeNull();
      await user.click(btn);
      expect(openImages).toHaveBeenCalledTimes(1);
      act(() => useApp.setState({ portraits: Object.fromEntries(gd.characters.map((c) => [c.id, 'data:image/png;base64,AA=='])) }));
      expect(screen.getByTestId('portrait-reset')).toHaveAccessibleName('Remove your picture');
    } finally {
      delete (window as unknown as { czno?: unknown }).czno;
    }
  });

  it('shows the equipped partner with its passive (CH7)', () => {
    setup();
    const def = gd.partners[0];
    act(() => {
      const id = useApp.getState().addPartner(def.id);
      useApp.getState().updateCharacter('adelheid', { partnerInstanceId: id });
      useUi.setState({ characterId: 'adelheid' });
    });
    render(<CharactersPage />);
    // Round 3 (N4): the partner shows once, in the showcase picture; the full passive opens from "Partner passive" beside it.
    expect(screen.queryByTestId('list-partner-summary')).toBeNull();
    const box = screen.getByTestId('list-partner-passive');
    expect(box).not.toHaveTextContent(def.passive.name);
    fireEvent.click(within(box).getByRole('button', { name: 'Partner passive' }));
    expect(box).toHaveTextContent(def.passive.name);
  });

  it('shows goal bars for a geared character, none for one without pieces (CH8)', () => {
    setup();
    act(() => useUi.setState({ characterId: 'adelheid' }));
    render(<CharactersPage />);
    const bars = screen.getByTestId('list-goal-bars');
    expect(bars.querySelectorAll('.goal-bar').length).toBeGreaterThan(0);
    for (const b of bars.querySelectorAll('.goal-bar')) expect(b.className).toMatch(/ok|short/);
    fireEvent.click(screen.getByTestId('char-row-amir'));
    expect(screen.queryByTestId('list-goal-bars')).toBeNull();
  });

  it('warns about a low level and updates it with one click (CH10)', async () => {
    const user = userEvent.setup();
    setup();
    act(() => {
      useApp.getState().updateCharacter('adelheid', { level: 20, promotion: 5 });
      useApp.getState().updateCharacter('blazebell', { level: 60, promotion: 5 });
      useUi.setState({ characterId: 'adelheid' });
    });
    render(<CharactersPage />);
    expect(screen.getByTestId('list-level-warning')).toHaveTextContent('level 20 of 60');
    await user.click(screen.getByTestId('list-level-update'));
    expect(useApp.getState().account.characters.adelheid.level).toBe(60);
    expect(screen.queryByTestId('list-level-warning')).toBeNull();
    // a maxed character has no warning
    fireEvent.click(screen.getByTestId('char-row-blazebell'));
    expect(screen.queryByTestId('list-level-warning')).toBeNull();
  });
});

describe('Characters list: several at once (CH11)', () => {
  it('locks the ticked builds, moves them to the top of the priority, and leads to Optimize roster', async () => {
    const user = userEvent.setup();
    setup();
    render(<CharactersPage />);
    expect(screen.queryByTestId('list-bulk')).toBeNull();
    await user.click(screen.getByTestId('char-pick-nine'));
    await user.click(screen.getByTestId('char-pick-amir'));
    const bar = screen.getByTestId('list-bulk');
    expect(bar).toHaveTextContent('2 selected');
    await user.click(within(bar).getByTestId('bulk-lock'));
    expect(useApp.getState().account.characters.nine.locked).toBe(true);
    expect(useApp.getState().account.characters.amir.locked).toBe(true);
    expect(useApp.getState().account.characters.adelheid?.locked ?? false).toBe(false);
    await user.click(within(bar).getByTestId('bulk-top'));
    expect(rowIds().slice(0, 2).sort()).toEqual(['amir', 'nine']);
    await user.click(within(bar).getByTestId('bulk-unlock'));
    expect(useApp.getState().account.characters.nine.locked).toBe(false);
    await user.click(within(bar).getByTestId('bulk-roster'));
    expect(localStorage.getItem('czno.charactersView')).toBe('goals');
  });
});
