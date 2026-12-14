// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { advisorCharacter, buildRoleOf, judgeRelic } from '@/domain/relics/advisor';
import { isX, kitOf, mainCard } from '@/domain/relics/kit';
import { CHAOS_WORLDS, chaosWorldName, isGeneralRelic, relicData, type RelicItem } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { ObtainSection, RelicTile, relicWorldInfo } from '@/ui/components/RelicTile';
import { RelicPopover } from '@/ui/components/RelicPopover';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';

const gd = bundledGameData();
beforeEach(() => act(() => useApp.setState({ gd, account: emptyAccount() })));
afterEach(() => cleanup());

const multiWorld = relicData.items.find((i) => !isGeneralRelic(i) && !i.sortieOnly && !i.jointOnly && (i.chaosWorlds ?? []).length > 1)!;
const withObtain = (obtain: Partial<NonNullable<RelicItem['obtain']>>): RelicItem => ({ ...multiWorld, obtain: { encounterTypes: ['NORMAL'], delangShop: false, worlds: [], monsterDrops: [], ...obtain } as NonNullable<RelicItem['obtain']> });

describe('Slot · World line follows the world (item 1)', () => {
  it('a specific world shows only that world; all worlds show General or first world +N with every name in the title', () => {
    const w = multiWorld.chaosWorlds![1];
    expect(relicWorldInfo(multiWorld, w).text).toBe(chaosWorldName(w));
    const all = relicWorldInfo(multiWorld, 'all');
    expect(all.text).toMatch(/ \+\d+$/);
    for (const x of multiWorld.chaosWorlds!) expect(all.title).toContain(chaosWorldName(x));
    const general = relicData.items.find((i) => i.id === 'eq_pub_038')!;
    expect(relicWorldInfo(general, 'all').text).toBe('General');
  });

  it('the tile and its prop show the picked world', () => {
    const w = multiWorld.chaosWorlds![0];
    const { rerender } = render(<RelicTile item={multiWorld} testId="t" world={w} />);
    expect(within(screen.getByTestId('t')).getByTestId('relic-world-badge')).toHaveTextContent(new RegExp(`^${chaosWorldName(w)}$`));
    rerender(<RelicTile item={multiWorld} testId="t" world="all" />);
    expect(within(screen.getByTestId('t')).getByTestId('relic-world-badge').textContent).toMatch(/ \+\d+$/);
  });
});

describe('one short effect line on the compact cards (item 3)', () => {
  it('a hidden-effects tile shows the first effect line once, truncated by CSS, full text in the title', () => {
    const item = relicData.items.find((i) => i.lines.length > 1)!;
    render(<RelicTile item={item} testId="t" effects="hidden" />);
    const line = within(screen.getByTestId('t')).getByTestId('relic-effect-line');
    expect(line).toBeInTheDocument();
    expect(within(screen.getByTestId('t')).queryByTestId('relic-tile-effects')).toBeNull();
    expect(line.getAttribute('title')).toContain(item.lines[1].text.slice(0, 8));
  });

  it('Suggested relics cards carry the line', () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    expect(screen.getAllByTestId('relic-effect-line').length).toBeGreaterThan(0);
  });
});

describe('Show the math lists only the inputs the effect uses (item 4), no top-ranked text (item 5)', () => {
  const OBSIDIAN = relicData.items.find((i) => i.id === 'eq_pub_006')!; // +12% Damage Amount
  const find = () => {
    for (const c of gd.characters) {
      const who = advisorCharacter(c.id, gd.gameTables?.growthGuide?.[c.id]?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), c.id));
      const main = mainCard(kitOf(c.id));
      if (!who || !main || isX(main)) continue;
      const v = judgeRelic(OBSIDIAN, who);
      if (v.gain && v.gain.row === 'normal' && !v.fallback) return { v, name: who.name };
    }
    throw new Error('no character');
  };

  it('a Damage Amount relic shows one before-and-after hit and omits unused inputs', async () => {
    const user = userEvent.setup();
    const { v, name } = find();
    render(<RelicPopover verdict={v} chaos="all" characterName={name} trigger={<span>open</span>} />);
    await user.click(screen.getByText('open'));
    const pop = screen.getByTestId('relic-pop');
    expect(within(pop).queryByTestId('advisor-usage')).toBeNull();
    expect(pop.textContent).not.toMatch(/top-ranked/);
    await user.click(within(pop).getByTestId('relic-pop-math-toggle'));
    const math = within(pop).getByTestId('relic-pop-math').textContent ?? '';
    expect(math).toMatch(/Card: /);
    expect(math).toMatch(/Hit with the piece: ~[\d,]+ → ~[\d,]+ \(\+[\d,]+\)$/);
    expect(math).toContain('Measured on: a generic build');
    expect(math).not.toMatch(/Hit without|Other Damage Amount|Crit Chance|Crit DMG|AP spent|Stacks:| · /);
  });
});

describe('How to obtain (item 7)', () => {
  it('Every Chaos world when all are listed, "except X" for nine, else up to three chips and +N', () => {
    const { rerender } = render(<ObtainSection item={withObtain({ worlds: [...CHAOS_WORLDS] })} />);
    expect(screen.getByTestId('obtain-worlds')).toHaveTextContent(/^Every Chaos world$/);
    rerender(<ObtainSection item={withObtain({ worlds: CHAOS_WORLDS.slice(1) })} />);
    expect(screen.getByTestId('obtain-worlds')).toHaveTextContent(`Every Chaos world except ${chaosWorldName(CHAOS_WORLDS[0])}`);
    rerender(<ObtainSection item={withObtain({ worlds: CHAOS_WORLDS.slice(0, 5) })} />);
    expect(screen.queryByTestId('obtain-worlds')).toBeNull();
    expect(screen.getAllByTestId('obtain-world-chip')).toHaveLength(3);
    expect(screen.getByText('+2 more')).toBeInTheDocument();
    // the owner 2026-12-13: "+N more" opens the rest, "Less" folds them again.
    fireEvent.click(screen.getByTestId('obtain-more'));
    expect(screen.getAllByTestId('obtain-world-chip')).toHaveLength(5);
    fireEvent.click(screen.getByText('Less'));
    expect(screen.getAllByTestId('obtain-world-chip')).toHaveLength(3);
  });

  it('monster drops are collapsed behind a count and expand to chips; the per-world list shows for a picked world', async () => {
    const user = userEvent.setup();
    render(<ObtainSection item={withObtain({ monsterDrops: ['Zed', 'Abe', 'Moe'] })} />);
    expect(screen.getByTestId('obtain-drops-toggle')).toHaveTextContent('Drops from 3 monsters');
    expect(screen.queryByTestId('obtain-drops')).toBeNull();
    await user.click(screen.getByTestId('obtain-drops-toggle'));
    expect([...screen.getByTestId('obtain-drops').querySelectorAll('.obtain-chip')].map((c) => c.textContent)).toEqual(['Abe', 'Moe', 'Zed']);
    cleanup();
    const w = CHAOS_WORLDS[0];
    const item = withObtain({ monsterDrops: ['Zed', 'Abe'] });
    item.obtain!.monsterDropsByWorld = { [w]: ['Abe', 'Zed'] };
    render(<ObtainSection item={item} world={w} />);
    expect(screen.getByTestId('obtain-drops-here')).toHaveTextContent(`Drops in ${chaosWorldName(w)} from: Abe, Zed`);
  });
});
