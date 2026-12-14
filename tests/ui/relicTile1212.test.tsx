// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { SaveDataCard } from '@/ui/components/SaveDataCard';
import { RelicTile } from '@/ui/components/RelicTile';
import { KeywordText } from '@/ui/components/KeywordText';
import { isGeneralRelic, isRelicListed, relicData, relicStatsByStar } from '@/domain/relics/relics';

afterEach(() => cleanup());

const byId = (id: string) => relicData.items.find((i) => i.id === id)!;

describe('RelicTile (2026-12-12)', () => {
  beforeEach(() => localStorage.clear());

  it('shows the rarity class and tag, the "Slot · World" meta line, the 5-star stat row and bold numbers in the effects', () => {
    const item = relicData.items.find((i) => i.rarity === 'unique' && i.slot === 'weapon' && !i.sortieOnly && !i.jointOnly && i.lines.some((l) => /\d/.test(l.text)))!;
    const { container } = render(<RelicTile item={item} testId="tile" />);
    const tile = screen.getByTestId('tile');
    expect(tile).toHaveClass('rtile', 'rarity-unique');
    expect(within(tile).getByTestId('relic-rarity-tag')).toHaveClass('rarity-badge-unique');
    expect(tile.querySelector('.rtile-meta')).toHaveTextContent(/^Weapon · /);
    expect(within(tile).getByTestId('relic-world-badge').textContent).toBeTruthy();
    const five = relicStatsByStar('weapon', 'unique')[4];
    expect(within(tile).getByTestId('relic-stats')).toHaveTextContent(`Attack${five.value}`);
    expect(container.querySelectorAll('.relic-line').length).toBe(item.lines.length);
    expect(container.querySelectorAll('b.num').length).toBeGreaterThan(0);
  });

  it('KeywordText bolds numbers in plain text only, and can be told not to', () => {
    const { container, rerender } = render(<KeywordText text="Deal +12% damage 2 times, Lv2 stays, 0.2 more" />);
    expect([...container.querySelectorAll('b.num')].map((b) => b.textContent)).toEqual(['+12%', '2', '0.2']);
    rerender(<KeywordText text="Deal +12% damage 2 times" numbers={false} />);
    expect(container.querySelectorAll('b.num')).toHaveLength(0);
  });

  it('effects="toggle" starts closed; a click on the card or Details opens the overlay, a click again closes it', async () => {
    const user = userEvent.setup();
    render(<RelicTile item={byId('eq_nih_004')} testId="tile" effects="toggle" actions={<button type="button" data-testid="x">Change</button>} />);
    const tile = screen.getByTestId('tile');
    expect(within(tile).queryByTestId('relic-tile-effects')).toBeNull();
    await user.click(within(tile).getByTestId('relic-stats'));
    expect(screen.getByTestId('relic-tile-effects-full')).toBeInTheDocument();
    await user.click(within(tile).getByTestId('x')); // a button in the actions does not toggle
    expect(screen.getByTestId('relic-tile-effects-full')).toBeInTheDocument();
    await user.click(within(tile).getByTestId('relic-details'));
    expect(screen.queryByTestId('relic-tile-effects-full')).toBeNull();
  });
});

describe('Relics page search ignores every filter (2026-12-12)', () => {
  beforeEach(() => localStorage.clear());

  it('finds a General relic through paused Chaos filters and keeps story and Sortie relics out', async () => {
    const user = userEvent.setup();
    const general = byId('eq_pub_001');
    const story = byId('eq_event_1055_01');
    const sortie = relicData.items.find((i) => i.sortieOnly)!;
    render(<RelicsPage />);
    expect(screen.queryByTestId('relic-search-all')).toBeNull();
    await user.click(screen.getByTestId('relic-slot-armor'));
    await user.click(screen.getByTestId('relic-rarity-rare'));
    expect(screen.queryByTestId(`relic-${general.id}`)).toBeNull();
    const search = screen.getByTestId('relic-search');
    await user.type(search, general.name);
    expect(screen.getByTestId('relic-search-all')).toHaveTextContent('Searching all Chaos relics, filters paused');
    const card = await screen.findByTestId(`relic-${general.id}`);
    expect(within(card).getByTestId('relic-world-badge')).toHaveTextContent('General');
    await user.clear(search);
    await user.type(search, story.name);
    expect(screen.queryByTestId(`relic-${story.id}`)).toBeNull();
    // The search stays in the current tab: a Sortie piece is not in the Chaos list, but is found in the Sortie tab, which says so.
    await user.clear(search);
    await user.type(search, sortie.name);
    expect(screen.queryByTestId(`relic-${sortie.id}`)).toBeNull();
    await user.click(within(screen.getByTestId('relic-section')).getByRole('tab', { name: 'Sortie relics' }));
    expect(screen.getByTestId('relic-search-all')).toHaveTextContent('Searching all Sortie relics, filters paused');
    expect(within(await screen.findByTestId(`relic-${sortie.id}`)).getByTestId('relic-world-badge')).toHaveTextContent('Sortie');
    await user.click(within(screen.getByTestId('relic-section')).getByRole('tab', { name: 'Chaos relics' }));
    // Cleared: the note goes and the saved filters apply again.
    await user.clear(search);
    expect(screen.queryByTestId('relic-search-all')).toBeNull();
    expect(screen.getByTestId('relic-slot-armor')).toHaveClass('on');
    expect(screen.getByTestId('relic-rarity-rare')).toHaveClass('on');
    expect(screen.queryByTestId(`relic-${general.id}`)).toBeNull();
    expect(screen.queryByTestId(`relic-${sortie.id}`)).toBeNull();
  });
});

describe('Save Data tiles (2026-12-12)', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
  });
  const saves = [{ id: 'a', name: 'Main', score: 66100, favorite: 3, locked: true, relics: [{ id: 'eq_nih_004', star: 5 }], slots: [1] }];

  it('an imported relic opens its effects on a click; in the Optimizer it also has a small secondary Change', async () => {
    const user = userEvent.setup();
    act(() => useApp.getState().updateCharacter('nine', { owned: true, saveData: saves }));
    const { rerender } = render(<SaveDataCard characterId="nine" />);
    const tile = screen.getByTestId('savedata-open-armor');
    expect(within(tile).queryByTestId('relic-tile-effects')).toBeNull();
    expect(screen.queryByTestId('savedata-change-armor')).toBeNull();
    await user.click(within(tile).getByTestId('relic-stats'));
    expect(screen.getAllByTestId('relic-line').length).toBeGreaterThan(0);
    await user.click(within(tile).getByTestId('relic-stats'));
    expect(screen.queryByTestId('relic-tile-effects-full')).toBeNull();
    rerender(<SaveDataCard characterId="nine" manual />);
    expect(screen.getByTestId('savedata-change-armor')).toHaveClass('ghost');
  });

  it('a relic assigned by hand has a dedicated Change button (not the secondary one)', async () => {
    act(() => useApp.getState().updateCharacter('nine', { owned: true, manualRelics: [{ id: 'eq_nih_004', star: 5 }], saveDataPick: 'manual' }));
    render(<SaveDataCard characterId="nine" manual />);
    const change = screen.getByTestId('savedata-change-armor');
    expect(change).toHaveTextContent('Change');
    expect(change).not.toHaveClass('ghost');
  });
});

describe('Relic round 4: order, Details overlap, two-line names', () => {
  beforeEach(() => localStorage.clear());

  it('sortRelics orders by slot, then rarity (unique first), then name A to Z', async () => {
    const { sortRelics, RELIC_SLOTS, RELIC_RARITIES } = await import('@/domain/relics/relics');
    const mk = (name: string, rarity: string, slot = 'weapon') => ({ name, rarity, slot }) as never;
    const out = sortRelics([mk('B', 'common'), mk('Z', 'unique'), mk('A', 'rare'), mk('C', 'legend'), mk('A', 'uncommon'), mk('Y', 'unique'), mk('Q', 'common', 'armor')]) as { name: string; rarity: string; slot: string }[];
    expect(out.map((o) => `${o.slot}:${o.rarity}:${o.name}`)).toEqual(['weapon:unique:Y', 'weapon:unique:Z', 'weapon:legend:C', 'weapon:rare:A', 'weapon:uncommon:A', 'weapon:common:B', 'armor:common:Q']);
    const real = sortRelics(relicData.items.filter(isRelicListed));
    for (let i = 1; i < real.length; i++) {
      const a = real[i - 1], b = real[i];
      if (a.slot !== b.slot) { expect(RELIC_SLOTS.indexOf(a.slot)).toBeLessThan(RELIC_SLOTS.indexOf(b.slot)); continue; }
      if (a.rarity !== b.rarity) expect(RELIC_RARITIES.indexOf(a.rarity)).toBeGreaterThan(RELIC_RARITIES.indexOf(b.rarity));
      else expect(a.name.localeCompare(b.name)).toBeLessThanOrEqual(0);
    }
  });

  it('a clamped card reserves the Details button space and gives every name a fixed two-line area', () => {
    const item = relicData.items.find((i) => isRelicListed(i) && !i.sortieOnly && !i.jointOnly && i.obtain && i.obtain.worlds.length > 0)!;
    const { container } = render(<RelicTile item={item} testId="t" clamp />);
    expect(screen.getByTestId('relic-details')).toBeInTheDocument();
    expect(container.querySelector('.rtile-effects')).toHaveClass('clipped', 'reserve-details');
    expect(screen.getByTestId('t')).toHaveClass('rtile-fixed');
    expect(container.querySelector('.rtile-name')).toHaveAttribute('title', item.name);
  });

  it('the Details overlay shares the popup section styles: headings, one text style, chips, Close', async () => {
    const item = relicData.items.find((i) => isRelicListed(i) && !i.sortieOnly && !i.jointOnly && i.obtain && i.obtain.worlds.length > 0)!;
    render(<RelicTile item={item} testId="t" clamp />);
    await userEvent.click(screen.getByTestId('relic-details'));
    const ov = screen.getByTestId('relic-overlay');
    expect([...ov.querySelectorAll('.rsec-h')].map((h) => h.textContent)).toEqual(['Effects', 'How to obtain']);
    expect(ov.querySelector('.rtext')).toBeTruthy();
    expect(ov.querySelectorAll('.rchip').length).toBeGreaterThan(0);
  });
});
