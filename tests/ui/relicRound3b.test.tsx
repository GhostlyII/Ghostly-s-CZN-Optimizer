// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { advisorCharacter, buildRoleOf, clearRelicAdvisorCache, judgeRelic } from '@/domain/relics/advisor';
import { gainText, hitChange, kitGain, mathInputRows, namedHit, relicHitChange } from '@/domain/relics/kitGain';
import { CHAOS_WORLDS, CHAOS_WORLDS_NEWEST_FIRST, chaosWorldName, encounterWords, isGeneralRelic, relicData, relicSourceBadge, type RelicItem } from '@/domain/relics/relics';
import { setTopUsage } from '@/domain/relics/topUsage';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { FragmentCard } from '@/ui/components/FragmentCard';
import { RelicPopover } from '@/ui/components/RelicPopover';
import { ObtainSection, RelicTile, relicWorldInfo } from '@/ui/components/RelicTile';

// Round 3b (the desktop shell round 3 review): one group per finding.
const gd = bundledGameData();
beforeEach(() => act(() => useApp.setState({ gd, account: emptyAccount() })));
afterEach(() => {
  cleanup();
  setTopUsage(null);
  clearRelicAdvisorCache();
  vi.unstubAllGlobals();
});

const multiWorld = relicData.items.find((i) => !isGeneralRelic(i) && !i.sortieOnly && !i.jointOnly && (i.chaosWorlds ?? []).length > 2)!;
const withObtain = (obtain: Partial<NonNullable<RelicItem['obtain']>>, base: RelicItem = multiWorld): RelicItem => ({
  ...base,
  obtain: { encounterTypes: ['NORMAL'], delangShop: false, worlds: [], monsterDrops: [], ...obtain } as NonNullable<RelicItem['obtain']>,
});

describe('item 1: Details whenever there is How to obtain data', () => {
  it('a short-effect card (nothing overflows in jsdom) shows Details when it has obtain data, and opens How to obtain', async () => {
    const user = userEvent.setup();
    render(<RelicTile item={withObtain({ worlds: [multiWorld.chaosWorlds![0]] })} testId="t" clamp />);
    await user.click(within(screen.getByTestId('t')).getByTestId('relic-details'));
    expect(screen.getByTestId('relic-obtain')).toBeInTheDocument();
  });
  it.each(['eq_p_var_001', 'eq_p_var_005', 'eq_p_var_010'])('opens Details for %s even when its effect fits', async (id) => {
    const item = relicData.items.find((i) => i.id === id)!;
    expect(relicWorldInfo(item, 'all').text).toBe('World unknown');
    render(<RelicTile item={item} testId="t" clamp />);
    await userEvent.setup().click(screen.getByTestId('relic-details'));
    const section = within(screen.getByTestId('relic-obtain'));
    expect(section.getByText('How to obtain')).toBeInTheDocument();
    expect(section.getByText('Unknown')).toBeInTheDocument();
  });

  it('no obtain data and no overflow: no Details', () => {
    render(<RelicTile item={{ ...multiWorld, obtain: undefined }} testId="t" clamp />);
    expect(screen.queryByTestId('relic-details')).toBeNull();
  });
});

describe('items 2 and 3: drops by world', () => {
  const w1 = CHAOS_WORLDS[0];
  const w2 = CHAOS_WORLDS[1];
  it('a picked world with no matching drops says so and never lists the other worlds', () => {
    const item = withObtain({ worlds: [w2], monsterDrops: ['Zed'], monsterDropsByWorld: { [w2]: ['Zed'] } });
    render(<ObtainSection item={item} world={w1} />);
    expect(screen.getByTestId('obtain-drops-none')).toHaveTextContent(`No drops recorded in ${chaosWorldName(w1)}`);
    expect(screen.queryByTestId('obtain-drops-details')).toBeNull();
    expect(document.body.textContent).not.toContain('Zed');
  });
  it('an empty per-world map with a flat list shows the names under "World not confirmed"', async () => {
    const user = userEvent.setup();
    render(<ObtainSection item={withObtain({ monsterDrops: ['Senectus'], monsterDropsByWorld: {} })} />);
    expect(screen.getByTestId('obtain-drops-toggle')).toHaveTextContent('Drops from 1 monster');
    await user.click(screen.getByTestId('obtain-drops-toggle'));
    const box = screen.getByTestId('obtain-drops');
    expect(box).toHaveTextContent('World not confirmed');
    expect(box).toHaveTextContent('Senectus');
  });
  it('a partly mapped list keeps its worlds and adds the unconfirmed names', async () => {
    const user = userEvent.setup();
    render(<ObtainSection item={withObtain({ monsterDrops: ['Abe', 'Zed'], monsterDropsByWorld: { [w1]: ['Abe'] } })} />);
    await user.click(screen.getByTestId('obtain-drops-toggle'));
    const box = screen.getByTestId('obtain-drops');
    expect(box).toHaveTextContent(chaosWorldName(w1));
    expect(box).toHaveTextContent('World not confirmed');
    expect(box).toHaveTextContent('Zed');
  });
});

describe('item 11: a VIDEO route is the Fusion Mode source chip', () => {
  it('shows Fusion Mode, never the raw token', () => {
    expect(encounterWords(['VIDEO'])).toEqual(['Fusion Mode']);
    render(<ObtainSection item={withObtain({ encounterTypes: ['VIDEO'], worlds: [CHAOS_WORLDS[0]] })} />);
    expect(screen.getByTestId('obtain-chips')).toHaveTextContent('Fusion Mode');
    expect(document.body.textContent).not.toMatch(/VIDEO/);
  });
});

describe('item 7: one world label for the card and the popup badge', () => {
  it('newest first, "General" before the picked world, and a saved piece outside the picked world shows its own first world', () => {
    const newest = [...multiWorld.chaosWorlds!].sort((a, b) => CHAOS_WORLDS_NEWEST_FIRST.indexOf(a) - CHAOS_WORLDS_NEWEST_FIRST.indexOf(b));
    for (const w of ['all', ...CHAOS_WORLDS, 'general']) expect(relicWorldInfo(multiWorld, w)).toEqual(relicSourceBadge(multiWorld, w));
    const own = `${chaosWorldName(newest[0])} +${newest.length - 1}`;
    expect(relicWorldInfo(multiWorld, 'all').text).toBe(own);
    const outside = CHAOS_WORLDS.find((w) => !multiWorld.chaosWorlds!.includes(w))!;
    expect(relicWorldInfo(multiWorld, outside).text).toBe(own);
    expect(relicWorldInfo(multiWorld, 'general').text).toBe(own);
    expect(relicWorldInfo(multiWorld, newest[1]).text).toBe(chaosWorldName(newest[1]));
    const general = relicData.items.find((i) => i.id === 'eq_pub_038')!;
    for (const w of ['all', CHAOS_WORLDS[0], 'general']) expect(relicWorldInfo(general, w).text).toBe('General');
  });
});

describe('items 4 and 5: the math reads the effects the estimate applied', () => {
  const who = (id: string) => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), id));
  const damageRelic = relicData.items.find((i) => i.id === 'eq_pub_006')!; // +12% Damage Amount
  const find = () => {
    for (const c of gd.characters) {
      const w = who(c.id);
      if (!w || w.isSupport) continue;
      const g = kitGain(damageRelic, c.id, w.name, w.attribute);
      if (g.row === 'normal' && g.card) return { id: c.id, name: w.name, attribute: w.attribute };
    }
    throw new Error('no character');
  };

  it('a Crit DMG effect whose card limit the card fails is not applied, so no Crit inputs are listed', () => {
    const { id, name, attribute } = find();
    const rejected = { ...damageRelic.effects![0], kind: 'critDmg' as const, value: 20, cards: { types: ['CARD_POWER'], talents: [], egoTypes: [], rarity: [] } };
    const item: RelicItem = { ...damageRelic, effects: [...damageRelic.effects!, rejected] };
    const g = kitGain(item, id, name, attribute);
    expect(g.applied).not.toContain(rejected);
    expect(g.applied!.some((e) => e.kind === 'damageAmount')).toBe(true);
    const rows = mathInputRows(item, g);
    expect(rows.map((r) => r.label)).not.toContain('Crit Chance');
    expect(rows.map((r) => r.label)).not.toContain('Other Damage Amount');
    // The generic-build subtitle never repeats what the rows show and names no crit for a non-crit effect.
    expect(rows.find((r) => r.label === 'Measured on')!.value).toBe('a generic build');
  });

  it('a Crit DMG effect the card meets is applied and lists the crit rows', () => {
    const { id, name, attribute } = find();
    const crit = { ...damageRelic.effects![0], kind: 'critDmg' as const, value: 20 };
    const item: RelicItem = { ...damageRelic, effects: [crit] };
    const g = kitGain(item, id, name, attribute);
    expect(g.applied).toContain(crit);
    expect(mathInputRows(item, g).map((r) => r.label)).toEqual(expect.arrayContaining(['Crit Chance', 'Crit DMG']));
    expect(mathInputRows(item, g)).toContainEqual({ label: 'Crit Chance', value: '50.0%' });
    expect(mathInputRows(item, g)).toContainEqual({ label: 'Crit DMG', value: '200%' });
  });

  it('the named hit uses the best Save Data card with its own baseline; the average is worded separately', () => {
    let hit: { item: RelicItem; id: string; name: string; attribute: string } | null = null;
    for (const c of gd.characters) {
      const w = who(c.id);
      if (!w || w.isSupport || hit) continue;
      for (const it of relicData.items.filter((i) => (i.effects ?? []).some((e) => e.kind === 'damageAmount' && e.cards))) {
        const g = kitGain(it, c.id, w.name, w.attribute);
        if (g.focus && g.focus.count > 1 && Math.abs(g.focus.best.gain - g.gain) > 0.5) { hit = { item: it, id: c.id, name: w.name, attribute: w.attribute }; break; }
      }
    }
    expect(hit).not.toBeNull();
    const g = kitGain(hit!.item, hit!.id, hit!.name, hit!.attribute);
    expect(namedHit(g).gain).toBe(g.focus!.best.gain);
    const before = g.baseHit!;
    expect(relicHitChange(g)).toBe(hitChange(before, before * (1 + g.focus!.best.gain / 100)));
    expect(relicHitChange(g)).not.toBe(hitChange(before, before * (1 + g.gain / 100)));
    expect(gainText(g)).toContain(`About +${g.gain.toFixed(1)}% average damage across the Save Data cards.`);
  });
});

describe('item 6: no ranking provenance for players', () => {
  it('a ranked-source support verdict never shows "top-ranked players" in the pop-over', async () => {
    const user = userEvent.setup();
    setTopUsage({ teams: [{ members: ['nia', 'luke'], count: 40 }], relics: {} });
    clearRelicAdvisorCache();
    const c = advisorCharacter('nia', gd.gameTables?.growthGuide?.nia?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), 'nia'))!;
    const v = judgeRelic(relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!, c);
    expect(v.team?.source).toMatch(/teams it is often played with/);
    render(<RelicPopover verdict={v} chaos="all" characterName="Nia" trigger={<span>open</span>} />);
    await user.click(screen.getByText('open'));
    expect(screen.getByTestId('relic-pop').textContent).not.toMatch(/ranked/i);
    expect(JSON.stringify(v.reasons)).not.toMatch(/ranked/i);
  });
});

describe('item 8: Relics page columns', () => {
  const css = readFileSync('src/ui/styles/relicTile.css', 'utf8');
  it('340px cards on the Relics page only, a smaller minimum at 1500px and under, a wider cap from 2400px', () => {
    expect(css).toMatch(/\.page-relics \.relic-grid \{ grid-template-columns: repeat\(auto-fill, minmax\(min\(100%, 340px\), 1fr\)\); \}/);
    expect(css).toMatch(/@media \(max-width: 1500px\) \{ \.page-relics \.relic-grid[^}]*320px/);
    expect(css).toMatch(/@media \(min-width: 2400px\) \{ \.page\.page-relics \{ max-width: 2300px; \} \}/);
    expect(css).not.toMatch(/^\.relic-grid \{[^}]*300px/m);
  });
});

describe('item 9: the Details overlay clamps to the viewport and follows its own size', () => {
  it('sets a viewport max height, keeps itself on screen when it grows, and observes its size', async () => {
    const user = userEvent.setup();
    let cb: (() => void) | null = null;
    const observed: Element[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { cb = f; } observe(el: Element) { observed.push(el); } unobserve() {} disconnect() {} });
    render(<RelicTile item={withObtain({ worlds: [CHAOS_WORLDS[0]] })} testId="t" clamp />);
    await user.click(within(screen.getByTestId('t')).getByTestId('relic-details'));
    const dialog = screen.getByRole('dialog');
    expect(observed).toContain(dialog);
    expect(dialog.style.maxHeight).toBe(`${window.innerHeight - 16}px`);
    // The disclosure opens and the overlay gets taller: placing again keeps it inside the viewport.
    Object.defineProperty(dialog, 'offsetHeight', { configurable: true, get: () => window.innerHeight * 2 });
    act(() => cb!());
    expect(parseFloat(dialog.style.top)).toBe(8);
    Object.defineProperty(dialog, 'offsetHeight', { configurable: true, get: () => 300 });
    act(() => cb!());
    expect(parseFloat(dialog.style.top) + 300).toBeLessThanOrEqual(window.innerHeight - 8);
    const css = readFileSync('src/ui/styles/relicTile.css', 'utf8');
    expect(css).toMatch(/\.rtile\.rtile-portal \{[^}]*overflow-y: auto/);
    expect(css).toMatch(/\.rtile-card\.rtile-overlay > \.rtile-details \{ position: sticky/);
  });
});

describe('item 10: Compare builds reads each coloured stat to assistive tech', () => {
  it('a compared stat carries visually hidden words next to its value and keeps its mouse title', () => {
    const base = generateFragments(gd, { count: 2, seed: 5, levels: 'max' });
    const mine = { ...base[0], equippedBy: null, reservedFor: null };
    const other = { ...base[1], slot: mine.slot, equippedBy: null, reservedFor: null, mainStat: { ...mine.mainStat, value: mine.mainStat.value - 1 } };
    render(<FragmentCard f={mine} comparison={{ side: 'right', other, otherLabel: 'your current piece' }} />);
    const spoken = screen.getAllByTestId('compare-stat-spoken').map((n) => n.textContent ?? '');
    expect(spoken.length).toBeGreaterThan(0);
    expect(spoken.some((t) => /higher than your current piece/.test(t))).toBe(true);
    expect(screen.getAllByTitle('Higher than your current piece').length).toBeGreaterThan(0);
    // Each hidden text sits inside the stat's own element, so it is read with the value.
    for (const n of screen.getAllByTestId('compare-stat-spoken')) expect(n.parentElement!.getAttribute('title')).toBeTruthy();
    expect(readFileSync('src/ui/styles/compare.css', 'utf8')).toMatch(/\.sr-only \{[^}]*clip: rect\(0, 0, 0, 0\)/);
  });
});
