// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { bundledGameData } from '@/domain/gameData';
import { critValue } from '@/domain/calc/critValue';
import { VIEW_STATE_KEY } from '@/domain/inventory/pageInsights';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { SLOT_IDS, type Fragment } from '@/domain/types';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { FragmentCard } from '@/ui/components/FragmentCard';
import { CharacterPage } from '@/ui/pages/CharacterPage';
import { InventoryPage } from '@/ui/pages/InventoryPage';

// 5.0.138: Crit Value on pieces (chip, Inventory column and sort, Why this grade).
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const base = generateFragments(gd, { count: 1, seed: 5, levels: 'max' })[0];
const withSubs = (subs: { stat: string; value: number }[], main?: { stat: string; value: number }): Fragment => ({ ...base, substats: subs as never, mainStat: (main ?? { stat: 'atkPct', value: 30 }) as never, equippedBy: null, reservedFor: null });

beforeEach(async () => {
  localStorage.clear();
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'character', characterId: 'renoa', toasts: [], confirmReq: null }, true);
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

describe('Crit Value chip on piece cards', () => {
  it('shows "CV 19.2" for 2 x Crit Chance + Crit DMG of the substats, with the explanation in its title', () => {
    // 2 x 6.4 + 6.4 = 19.2
    render(<FragmentCard f={withSubs([{ stat: 'critRate', value: 6.4 }, { stat: 'critDmg', value: 6.4 }, { stat: 'hpFlat', value: 80 }])} />);
    const chip = screen.getByTestId('frag-cv');
    expect(chip).toHaveTextContent('Crit value 19.2');
    expect(chip.title).toBe('Crit Value: 2 × Crit Chance + Crit DMG from the substats (about 6.0 crit rolls). It ignores the character; the grade is for the character.');
    expect(chip.querySelectorAll('[tabindex], button, a')).toHaveLength(0);
    // In the footer (the header keeps its 5.0.137 layout so it never wraps); the footer pins to the bottom.
    expect(chip.parentElement!.className).toContain('frag-foot');
    expect(chip.closest('.frag-top')).toBeNull();
  });

  it('adds "Main stat Crit not included." for a Crit main stat, and shows nothing without a crit substat', () => {
    const { unmount } = render(<FragmentCard f={withSubs([{ stat: 'critDmg', value: 3.2 }], { stat: 'critRate', value: 25 })} />);
    expect(screen.getByTestId('frag-cv')).toHaveTextContent('Crit value 3.2');
    expect(screen.getByTestId('frag-cv').title).toContain(' Main stat Crit not included.');
    unmount();
    render(<FragmentCard f={withSubs([{ stat: 'hpFlat', value: 80 }, { stat: 'defFlat', value: 10 }],{ stat: 'critDmg', value: 40 })} />);
    expect(screen.queryByTestId('frag-cv')).toBeNull();
  });

  it('is not on the compact cards of the pinned Optimizer strip', () => {
    render(<FragmentCard compact f={withSubs([{ stat: 'critRate', value: 6.4 }])} />);
    expect(screen.queryByTestId('frag-cv')).toBeNull();
  });
});

describe('Inventory table column and sort', () => {
  it('has a CV column heading and a "Crit Value" sort that is remembered', async () => {
    act(() => {
      useApp.getState().addFragments(generateFragments(gd, { count: 30, seed: 9, levels: 'max' }));
      useApp.getState().updateSettings({ inventoryView: 'table', showAdvancedDetails: true });
    });
    render(<InventoryPage />);
    expect(within(screen.getByTestId('inv-table-head')).getByText('CV')).toBeInTheDocument();
    const sort = screen.getByTestId('inv-sort');
    expect(within(sort).getByRole('option', { name: 'Crit Value' })).toBeInTheDocument();
    await userEvent.selectOptions(sort, 'cv');
    expect(JSON.parse(localStorage.getItem(VIEW_STATE_KEY)!).sortKey).toBe('cv');
  });
});

describe('"Why this grade" Crit Value line', () => {
  it('names the Crit Value, the crit rolls and that it ignores the character', async () => {
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 120, seed: 7, levels: 'max', rarityWeights: { uncommon: 0, rare: 0 } }).map((f, i) => ({ ...f, id: `frag-${i}` })));
      st.updateCharacter('renoa', { owned: true });
      for (const slot of SLOT_IDS) {
        // the piece worn in the Shock slot must have crit substats for the line to appear
        const pool = useApp.getState().account.inventory.filter((x) => x.slot === slot && !x.equippedBy);
        const f = slot === 'shock' ? pool.find((x) => critValue(x).cv > 0) : pool[0];
        if (f) st.equip('renoa', f.id);
      }
    });
    const worn = useApp.getState().account.inventory.find((x) => x.equippedBy === 'renoa' && x.slot === 'shock')!;
    const cv = critValue(worn);
    expect(cv.cv).toBeGreaterThan(0);
    const user = userEvent.setup();
    render(<CharacterPage />);
    await user.click(within(screen.getByTestId('slot-card-shock')).getByTestId('piece-why-open'));
    expect(screen.getByTestId('piece-why-cv')).toHaveTextContent(`Crit Value ${cv.cv.toFixed(1)} (about ${(cv.cv / 3.2).toFixed(1)} crit rolls). Crit Value ignores the character; the grade above is for Renoa.`);
  });
});

describe('Inventory table CV cell and layout (5.0.138 review)', () => {
  it('shows the Crit Value of each piece in the CV cell (a dash without crit substats), and header and rows share one minimum width', () => {
    const proto = HTMLElement.prototype;
    const saved = { h: Object.getOwnPropertyDescriptor(proto, 'offsetHeight'), w: Object.getOwnPropertyDescriptor(proto, 'offsetWidth') };
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get: () => 800 });
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get: () => 1600 });
    try {
      const list = generateFragments(gd, { count: 12, seed: 21, levels: 'max' });
      act(() => {
        useApp.getState().addFragments(list);
        useApp.getState().updateSettings({ inventoryView: 'table', showAdvancedDetails: true });
      });
      render(<InventoryPage />);
      const cells = screen.queryAllByTestId('inv-cv');
      expect(cells.length).toBeGreaterThan(0);
      const expected = new Set(list.map((f) => (critValue(f).cv > 0 ? critValue(f).cv.toFixed(1) : '-')));
      for (const c of cells) expect(expected.has(c.textContent ?? '')).toBe(true);
      expect(cells.some((c) => c.textContent !== '-')).toBe(true);
      const head = screen.getByTestId('inv-table-head');
      expect(head.style.minWidth).toBe(screen.getByTestId('inv-table').style.minWidth);
      expect(parseInt(head.style.minWidth, 10)).toBeGreaterThan(1300);
    } finally {
      if (saved.h) Object.defineProperty(proto, 'offsetHeight', saved.h);
      else delete (proto as unknown as Record<string, unknown>).offsetHeight;
      if (saved.w) Object.defineProperty(proto, 'offsetWidth', saved.w);
      else delete (proto as unknown as Record<string, unknown>).offsetWidth;
    }
  });
});

describe('No crit block under "How this is scored" (5.0.138 review)', () => {
  const equipAll = () =>
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 120, seed: 7, levels: 'max', rarityWeights: { uncommon: 0, rare: 0 } }).map((f, i) => ({ ...f, id: `frag-${i}` })));
      st.updateCharacter('renoa', { owned: true });
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) st.equip('renoa', f.id);
      }
    });

  it('the old crit block is gone from "How this is scored" for a kit goal', () => {
    equipAll();
    render(<CharacterPage />);
    const why = screen.getByTestId('score-why');
    expect(within(why).queryByTestId('score-crit')).toBeNull();
    expect(why.textContent).not.toMatch(/Next crit roll/);
    expect(within(why).getByTestId('roll-worth')).toBeInTheDocument();
  });

  it('leaves no empty wrapper when the goal does not use it (Damage goal)', () => {
    equipAll();
    const base = defaultOptimizerConfig(gd, 'renoa', gd.profilesByCharacter.renoa[0]);
    act(() => useApp.getState().setOptimizerConfig('renoa', { ...base, objective: { ...base.objective, kind: 'damage' } }));
    render(<CharacterPage />);
    const why = screen.getByTestId('score-why');
    expect(within(why).queryByTestId('score-crit')).toBeNull();
    // 5.0.139: the roll table's bar fills (.rw-bar > div) are intentionally empty; every other div must hold something.
    for (const d of why.querySelectorAll('div:not(.rw-bar > div)')) expect(d.children.length > 0 || (d.textContent ?? '').trim().length > 0).toBe(true);
  });
});
