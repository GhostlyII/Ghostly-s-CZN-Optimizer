// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { searchOptionValues } from '../helpers/searchSelect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn } from '@/domain/relics/damageEstimate';
import { kitAbilities, kitOf, mainCard } from '@/domain/relics/kit';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { CharacterTeamsView } from '@/ui/components/CharacterTeamsView';
import { teamsForByAttribute } from '@/domain/teams/recommend';
import { RelicsPage } from '@/ui/pages/RelicsPage';

const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const est = (id: string) => { const kit = kitOf(id); const card = mainCard(kit); return { name: id, kit, card, abilities: kitAbilities(kit, card ? [card] : []), ap: 3, enemies: 1 }; };
const input = { atk: 1000, def: 600, baseDef: 400, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36, defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier' as const, shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '' };

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.125 shield and heal estimates (5.0.127: on the kit card)', () => {
  it('uses 0.3 x (base DEF + 0.5 x extra DEF) x the card % and adds Shield Gain / Heal Amount only for the piece that has it', () => {
    const none = estimateColumn(null, input, est('adelheid'));
    expect(none.rows.shield).toBeCloseTo(0.3 * (400 + 0.5 * 200) * 2, 6); // Garden of Secrets, 200% Shield
    const halo = estimateColumn(relic('eq_p_dll_004'), input, est('adelheid')); // Consecrated Halo: Shield Gain +25%
    expect(halo.marks.shield).toBe(true);
    expect(halo.rows.shield! / estimateColumn({ ...relic('eq_p_dll_004'), effects: [] }, input, est('adelheid')).rows.shield!).toBeCloseTo(1.25, 6); // against its own 5-star Defense
    const nia = estimateColumn(null, input, est('nia'));
    const stem = estimateColumn(relic('eq_g02_006'), input, est('nia')); // Shining World Tree Stem: Heal Amount +25%
    expect(stem.rows.heal! / nia.rows.heal!).toBeCloseTo(1.25, 6);
  });

  it('does not mark a piece that only mentions an enemy Shield', () => {
    const core = relicData.items.find((i) => /enemy with shield/i.test(i.lines.map((l) => l.text).join(' ')))!;
    expect(estimateColumn(core, input, est('adelheid')).marks.shield).toBeFalsy();
  });
});

describe('5.0.125 Relics page', () => {
  it('has no Source filter, offers a list view, and keeps the comparison until the app closes', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<RelicsPage />);
    expect(screen.queryByTestId('relic-source')).toBeNull();
    await user.click(within(screen.getByTestId('relic-view')).getByText('List'));
    expect(document.querySelector('[data-testid^="relic-list-"]')).not.toBeNull();
    const first = document.querySelector('[data-testid^="relic-compare-eq_"]') as HTMLElement;
    await user.click(first);
    expect(screen.getByTestId('relic-compare')).toBeInTheDocument();
    expect(screen.getByTestId('relic-compare-copy')).toBeInTheDocument();
    unmount();
    render(<RelicsPage />);
    expect(screen.getByTestId('relic-compare')).toBeInTheDocument();
    await user.click(screen.getByTestId('relic-compare-clear'));
  });
});

describe('5.0.125 Open in Teams view', () => {
  it('shows a header, numbered rows per attribute that collapse, the character highlighted, and a Use this team menu', () => {
    const owned = new Set(gd.characters.map((c) => c.id));
    const id = gd.characters.find((c) => teamsForByAttribute(gd, c.id, owned, () => 0, null, 3).length > 0)!.id;
    const groups = teamsForByAttribute(gd, id, owned, () => 0, null, 3);
    act(() => useUi.setState({ teamsFocus: null }));
    render(<CharacterTeamsView characterId={id} groups={groups} filtered={false} />);
    expect(screen.getByTestId('character-teams')).toHaveTextContent(gd.characterById[id].name);
    const rows = screen.getAllByTestId('ct-row');
    expect(rows.length).toBe(groups.reduce((n, g) => n + g.teams.length, 0));
    expect(rows[0].querySelector('.ct-member.focus')).not.toBeNull();
    expect(within(rows[0]).getByTestId(/^ct-use-/)).toHaveAttribute('placeholder', 'Use this team…');
    fireEvent.click(screen.getByTestId(`ct-toggle-${groups[0].attribute}`));
    expect(screen.getAllByTestId('ct-row').length).toBe(rows.length - groups[0].teams.length);
  });
});

// ---- 5.0.125 review follow-ups ----
import { BestForChip } from '@/ui/components/AssessmentExtras';

const dt = (types: Record<string, string>) => ({ types: Object.keys(types), getData: (k: string) => types[k] ?? '', setData: () => undefined, dropEffect: 'copy', effectAllowed: 'all' });

describe('5.0.125 review: data and estimates', () => {
  it('has Shield Gain / Heal Amount numbers for exactly the 13 unconditional self relics of the research note', () => {
    const want: Record<string, [string, number]> = {
      eq_p_dll_004: ['shieldGain', 25], eq_p_dll_ca_004: ['shieldGain', 30], eq_p_dll_010: ['shieldGain', 20], eq_p_dll_ca_010: ['shieldGain', 30],
      eq_p_var_010: ['shieldGain', 40], eq_pub_030: ['shieldGain', 20], eq_pub_ca_030: ['shieldGain', 30], eq_pub_ca_045: ['shieldGain', 80],
      eq_tut_001: ['shieldGain', 20], eq_g02_005: ['healAmount', 15], eq_g02_ca_005: ['healAmount', 25], eq_g02_006: ['healAmount', 25], eq_g02_ca_006: ['healAmount', 40],
    };
    const got: Record<string, [string, number]> = {};
    for (const it of relicData.items) for (const l of it.lines) for (const s of l.stats ?? []) if (s.stat === 'shieldGain' || s.stat === 'healAmount') got[it.id] = [s.stat, s.value];
    expect(got).toEqual(want);
    expect(relicData.items.filter((i) => i.lines.some((l) => l.stats?.some((s) => s.stat === 'shieldGain' || s.stat === 'healAmount') && l.kinds.includes('stat')))).toHaveLength(0);
  });

  it('the Celestial-only heal bonus is not counted for a heal card without the Celestial talent', () => {
    const nia = estimateColumn(relic('eq_g03_ca_008'), input, est('nia'));
    expect(nia.marks.heal).toBeFalsy();
    expect(nia.notCounted.join(' ')).toMatch(/only for Celestial cards/);
  });

  it('does not count "against targets owning Shield" or card-limited bonuses as giving a shield / heal', () => {
    for (const id of ['eq_dll_ca_010', 'eq_sec_ca_019', 'eq_p_dll_002', 'eq_g03_ca_008']) {
      const it = relicData.items.find((i) => i.id === id);
      if (it) expect(estimateColumn(it, input, est('adelheid')).marks.shield, id).toBeFalsy();
    }
  });

  it('applies a Defense % to the whole DEF (inferred) and marks the Shield row for it', () => {
    const it = relicData.items.find((i) => (i.effects ?? []).some((e) => e.kind === 'defPct' && !e.condition))!;
    const e = estimateColumn(it, input, est('adelheid'));
    expect(e.marks.shield).toBe(true);
    expect(e.rows.shield!).toBeGreaterThan(estimateColumn(null, input, est('adelheid')).rows.shield!);
  });
});

describe('5.0.125 review: relic compare panel', () => {
  it('replaces a column on a drop over it, adds on the Add area, refuses another slot; diffs and Copy work; an old Source filter is cleared', async () => {
    localStorage.setItem('czno.relics.source', JSON.stringify('season'));
    const writeText = vi.fn(async (_t: string) => undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<RelicsPage />);
    expect(JSON.parse(localStorage.getItem('czno.relics.source') ?? '""')).toBe('');
    const weapons = relicData.items.filter((i) => i.slot === 'weapon');
    const ids = Array.from(document.querySelectorAll('[data-testid^="relic-compare-eq_"]')).map((el) => el.getAttribute('data-testid')!.replace('relic-compare-', ''));
    const shown = weapons.filter((w) => ids.includes(w.id));
    await user.click(screen.getByTestId(`relic-compare-${shown[0].id}`));
    // Drop on the Add area: added as column 2.
    fireEvent.drop(screen.getByTestId('relic-compare-add'), { dataTransfer: dt({ 'text/x-czno-relic': shown[1].id }) });
    expect(screen.getByTestId('relic-compare-col-1')).toHaveTextContent(shown[1].name);
    // Drop on column 1's header: replaces it.
    fireEvent.drop(screen.getByTestId('relic-compare-col-0'), { dataTransfer: dt({ 'text/x-czno-relic': shown[2].id }) });
    expect(screen.getByTestId('relic-compare-col-0')).toHaveTextContent(shown[2].name);
    expect(screen.getAllByTestId(/^relic-compare-col-\d$/)).toHaveLength(2);
    // Another slot is refused with a message.
    const armor = relicData.items.find((i) => i.slot === 'armor')!;
    fireEvent.drop(screen.getByTestId('relic-compare-add'), { dataTransfer: dt({ 'text/x-czno-relic': armor.id }) });
    expect(screen.getAllByTestId(/^relic-compare-col-\d$/)).toHaveLength(2);
    expect(useUi.getState().toasts.some((t) => /one slot at a time/.test(t.text))).toBe(true);
    // Rows compare with the first column; Copy writes the comparison as text.
    expect(screen.getByTestId('relic-damage-normal')).toBeInTheDocument();
    await user.click(screen.getByTestId('relic-compare-copy'));
    expect(writeText).toHaveBeenCalled();
    expect(writeText.mock.calls[0][0]).toContain(shown[2].name);
    expect(writeText.mock.calls[0][0]).toMatch(/Estimated for .*card: /); // 5.0.127: rows are named after the card used
    await user.click(screen.getByTestId('relic-compare-clear'));
  });
});

describe('5.0.125 review: Use this team and the best-for pop-over', () => {
  it('offers Full-Scale Offensive, The Great Rift and a Chaos boss', async () => {
    const owned = new Set(gd.characters.map((c) => c.id));
    const id = gd.characters.find((c) => teamsForByAttribute(gd, c.id, owned, () => 0, null, 3).length > 0)!.id;
    render(<CharacterTeamsView characterId={id} groups={teamsForByAttribute(gd, id, owned, () => 0, null, 3)} filtered={false} />);
    const values = await searchOptionValues(screen.getAllByTestId(/^ct-use-/)[0]);
    expect(values.some((v) => v.startsWith('chaos:'))).toBe(true);
    expect(values.some((v) => v.startsWith('fso:'))).toBe(true);
    expect(values).toContain('rift:0');
  });

  it('opens as a pop-over, stays open while its own list scrolls, and closes on Esc', async () => {
    const suits = gd.characters.slice(0, 5).map((c) => c.id);
    const a = { bestFor: suits[0], suits, candidates: suits, now: 50, average: 60, best: 70 } as never;
    render(<BestForChip a={a} />);
    await userEvent.click(screen.getByTestId('bestfor-more'));
    const pop = screen.getByTestId('bestfor-grid');
    fireEvent.scroll(pop);
    expect(screen.getByTestId('bestfor-grid')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('bestfor-grid')).toBeNull();
  });
});
