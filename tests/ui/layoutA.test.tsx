// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { uptimeKey } from '@/domain/calc/sets';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig, enabledConstraints, searchConstraints, withStatGoals, type ConstraintEntry } from '@/domain/optimizer/prepare';
import { FINAL_STAT_IDS } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { FINAL_LABEL } from '@/ui/format';
import { setStatView } from '@/ui/statView';
import { pickSearch } from '../helpers/searchSelect';
import { FoldRow } from '@/ui/components/FoldRow';
import { FragmentEditor } from '@/ui/components/FragmentEditor';
import { OptimizerPage, goalRowsOf, setGoalBound } from '@/ui/pages/OptimizerPage';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

const G = 'Potential 7 stat goal (for A). x';
const O = 'Potential 7 stat goal (optional, for S). y';
const ent = (e: Partial<ConstraintEntry> & { stat: ConstraintEntry['stat'] }): ConstraintEntry => ({ enabled: true, ...e }) as ConstraintEntry;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  act(() => setStatView('combat'));
});

describe('Stat goal helpers (layout round)', () => {
  it('gives 13 empty rows in stat order', () => {
    const rows = goalRowsOf([]);
    expect(rows.map((r) => r.stat)).toEqual([...FINAL_STAT_IDS]);
    expect(rows).toHaveLength(13);
    expect(rows.every((r) => r.target === -1 && !r.on)).toBe(true);
  });

  it('merges several required goals into the effective limit and collapses them on edit', () => {
    const cs = [ent({ stat: 'atk', min: 600, note: G }), ent({ stat: 'atk', min: 650 }), ent({ stat: 'atk', min: 700, note: O, optional: true })];
    const row = goalRowsOf(cs).find((r) => r.stat === 'atk')!;
    expect(row).toMatchObject({ on: true, min: 650, max: null, target: 0, optional: [2] });
    expect(setGoalBound(cs, 'atk', 'max', 900, [])).toEqual([ent({ stat: 'atk', min: 650, max: 900, note: G }), cs[2]]);
  });

  it('creates a goal for an empty stat without a max key', () => {
    const r = setGoalBound([], 'def', 'min', 300, []);
    expect(r).toEqual([{ stat: 'def', min: 300, enabled: true }]);
    expect('max' in r[0]).toBe(false);
  });

  it('removes a cleared goal that has no default', () => {
    expect(setGoalBound([ent({ stat: 'def', min: 300 })], 'def', 'min', null, [])).toEqual([]);
  });

  it('puts the default back switched off, and a reload does not re-add it', () => {
    const def = ent({ stat: 'critRate', min: 60, note: G, basis: 'screen' });
    const r = setGoalBound([ent({ stat: 'critRate', min: 65, note: G })], 'critRate', 'min', null, [def]);
    expect(r).toEqual([{ ...def, enabled: false }]);
    const cfg = defaultOptimizerConfig(gd, 'renoa', null);
    const again = withStatGoals(gd, 'renoa', { ...cfg, constraints: r });
    expect(again.constraints.filter((c) => c.stat === 'critRate').every((c) => !c.enabled)).toBe(true);
    expect(again.constraints.find((c) => c.stat === 'critRate')!.min).toBe(60);
  });

  it('a cleared own goal is removed and typed again stays an own goal (never a guide goal)', () => {
    const def = ent({ stat: 'critRate', min: 60, note: G, basis: 'screen' });
    const cleared = setGoalBound([ent({ stat: 'critRate', min: 5 })], 'critRate', 'min', null, [def]);
    expect(cleared).toEqual([{ stat: 'critRate', min: 5, enabled: false }]);
    const typed = setGoalBound(cleared, 'critRate', 'min', 6, [def]);
    expect(typed).toEqual([{ stat: 'critRate', min: 6, enabled: true }]);
    expect(typed[0].note).toBeUndefined();
  });

  it('editing a live goal keeps switched-off goals on the same stat', () => {
    const off = ent({ stat: 'critRate', min: 60, note: G, enabled: false });
    const own = ent({ stat: 'critRate', min: 45 });
    const r = setGoalBound([off, own], 'critRate', 'min', 50, []);
    expect(r).toContainEqual(off);
    expect(r).toContainEqual({ stat: 'critRate', min: 50, enabled: true });
    expect(r).toHaveLength(2);
  });

  it('shows an off goal as a hint and keeps its note when typed into', () => {
    const cs = [ent({ stat: 'hp', min: 700, enabled: false, note: 'N' })];
    expect(goalRowsOf(cs).find((r) => r.stat === 'hp')).toMatchObject({ on: false, hintMin: 700, min: null });
    expect(setGoalBound(cs, 'hp', 'max', 900, [])).toEqual([{ stat: 'hp', max: 900, enabled: true, note: 'N' }]);
  });
});

describe('Optimizer rows and stat goals table (layout round)', () => {
  const saved = (id: string) => (useApp.getState().account.optimizerConfigs[id] as { constraints: ConstraintEntry[] }).constraints;
  const box = (stat: string, b: 'minimum' | 'maximum') => screen.getByRole('spinbutton', { name: `${stat} ${b}` }) as HTMLInputElement;

  async function setup(id: string, constraints?: ConstraintEntry[]) {
    useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    useUi.setState({ ...initialUi, page: 'optimizer', characterId: id, toasts: [], confirmReq: null }, true);
    useResults.setState({ byCharacter: {}, team: null });
    await useApp.getState().init(new MemoryStorageAdapter());
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 60, seed: 7, levels: 'max' }).map((f, i) => ({ ...f, id: `frag-${i}` })));
      st.updateCharacter(id, { owned: true });
      if (constraints) st.setOptimizerConfig(id, { ...defaultOptimizerConfig(gd, id, null), constraints, setRequirement: { mode: 'any' } });
    });
  }

  it('uses Enter and Space on Sets and keeps the score notice visible when folded', async () => {
    const id = 'renoa';
    await setup(id);
    const cfg = defaultOptimizerConfig(gd, id, null);
    const attribute = gd.characterById[id].attribute;
    const set = gd.sets.find(({ effects }) => effects.some(e => e.kind !== 'stat' && (!e.attribute || e.attribute === attribute)))!;
    act(() => useApp.getState().setOptimizerConfig(id, {
      ...cfg,
      objective: { ...cfg.objective, uptimes: Object.fromEntries(set.effects.map((_, i) => [uptimeKey(set.id, i), 0])) },
      setRequirement: { mode: 'options', options: [{ label: set.name, sets: [{ setId: set.id, pieces: set.pieces }] }], allowBroken: true },
    }));
    render(<OptimizerPage />);
    const heading = screen.getByRole('button', { name: /^Sets$/ });
    const notice = screen.getByTestId('opt-uncounted');
    expect(notice).toHaveTextContent(set.name);
    expect(screen.getByTestId('opt-character').parentElement?.querySelector('.ss-chevron')).toBeInTheDocument();
    heading.focus();
    fireEvent.keyDown(heading, { key: 'Enter' });
    expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('opt-set-mode')).toBeNull();
    expect(notice).toBeVisible();
    fireEvent.keyDown(heading, { key: ' ' });
    expect(heading).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('opt-set-mode')).toBeVisible();
  });

  it('places the panels in two column stacks', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    const kids = (id: string) => Array.from(screen.getByTestId(id).children) as HTMLElement[];
    const cl = kids('fold-opt.character-left');
    expect(cl).toHaveLength(2);
    expect(within(cl[0]).getByTestId('current-build-score')).toBeTruthy();
    expect(cl[1].textContent).toMatch(/^Customize build/);
    const cr = kids('fold-opt.character-right');
    expect(cr).toHaveLength(1);
    expect(cr[0].textContent).toMatch(/^Combat-only bonuses/);
    const fl = kids('fold-opt.filters-left');
    // Round 1.0 C3: Search moved out of the filters row into the right control column, under the Optimize button.
    expect(fl.map((e) => e.textContent ?? '')).toEqual([expect.stringMatching(/^Main stats/)]);
    const control = screen.getByTestId('opt-control');
    expect(within(control).getByText('Search', { selector: 'b' })).toBeTruthy();
    expect(control.querySelector('.opt-control-head [data-testid="opt-run"]')).toBeTruthy();
    expect(control.querySelector('.opt-control-head')!.textContent).not.toMatch(/Results/);
    expect(screen.getByTestId('opt-edit-stat-goals')).not.toHaveAttribute('open');
    expect(within(screen.getByTestId('opt-edit-stat-goals')).getByTestId('goal-table')).toBeTruthy();
    const fr = kids('fold-opt.filters-right');
    expect(fr).toHaveLength(2);
    expect(fr[0].textContent).toMatch(/^Sets/);
    expect(fr[1].textContent).toMatch(/^Which fragments may be used/);
    const rl = screen.getByTestId('opt-relics-pair');
    const a = within(rl).getByTestId('savedata-card');
    const b = within(rl).getByTestId('opt-suggested-relics');
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rl.nextElementSibling?.textContent).toMatch(/^Team buffs/);
    expect(within(screen.getByTestId('opt-results')).queryByTestId('relic-advisor')).toBeNull();
  });

  it('has a table row and Min / Max boxes for all 13 stats', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    const rows = within(screen.getByTestId('goal-table')).getAllByTestId(/^goal-row-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(FINAL_STAT_IDS.map((s) => `goal-row-${s}`));
    for (const s of FINAL_STAT_IDS) for (const b of ['minimum', 'maximum'] as const) expect(box(FINAL_LABEL[s], b)).toBeTruthy();
  });

  it('typing creates a goal and the hint counts it', async () => {
    await setup('renoa', [ent({ stat: 'critRate', min: 5 })]);
    render(<OptimizerPage />);
    fireEvent.change(box('DEF', 'minimum'), { target: { value: '300' } });
    expect(saved('renoa')).toContainEqual({ stat: 'def', min: 300, enabled: true });
    expect(screen.getByTestId('opt-active-goals')).toHaveTextContent('2 required goals');
  });

  it('clearing a guide goal switches it off, keeps its note and Before combat basis when retyped', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '' } });
    const e = saved('renoa').find((c) => c.stat === 'critRate')!;
    expect(e).toMatchObject({ enabled: false, min: 60 });
    expect(e.note).toMatch(/^Potential 7/);
    expect(box('Crit Chance', 'minimum').value).toBe('');
    expect(box('Crit Chance', 'minimum').placeholder).toBe('60');
    expect(screen.getByTestId('goal-tag-critRate').textContent).toContain('off');
    expect(searchConstraints({ constraints: saved('renoa') }).some((c) => c.stat === 'critRate')).toBe(false);
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '65' } });
    const e2 = saved('renoa').find((c) => c.stat === 'critRate')!;
    expect(e2).toMatchObject({ enabled: true, min: 65, note: e.note });
    expect(within(screen.getByTestId('goal-row-critRate')).getByTestId('goal-layer').textContent).toContain('Before combat');
  });

  it('shows an optional goal as a read-only hint, with no switch, and always counts it for ranking', async () => {
    await setup('arabella');
    render(<OptimizerPage />);
    expect(screen.queryByRole('switch', { name: /ATK optional goal/ })).toBeNull();
    expect(screen.queryAllByTestId(/^goal-optional-atk-/)).toHaveLength(0);
    expect(screen.getByTestId('goal-tag-atk')).toBeInTheDocument();
    expect(box('ATK', 'minimum').value).toBe('600');
    // A saved off-state is ignored: the optional goal still counts for ranking, and is still not a search target.
    const cons = defaultOptimizerConfig(gd, 'arabella', null).constraints.map((c) => (c.optional ? { ...c, enabled: false } : c));
    expect(enabledConstraints({ constraints: cons }).some((c) => c.stat === 'atk' && c.optional)).toBe(true);
    expect(searchConstraints({ constraints: cons }).some((c) => c.stat === 'atk' && c.optional)).toBe(false);
  });

  it('merges several required goals into the effective limit and collapses them on edit', () => {
    const cs = [ent({ stat: 'atk', min: 600, note: G }), ent({ stat: 'atk', min: 650 }), ent({ stat: 'atk', min: 700, note: O, optional: true })];
    const row = goalRowsOf(cs).find((r) => r.stat === 'atk')!;
    expect(row).toMatchObject({ on: true, min: 650, max: null, target: 0, optional: [2] });
    expect(setGoalBound(cs, 'atk', 'max', 900, [])).toEqual([ent({ stat: 'atk', min: 650, max: 900, note: G }), cs[2]]);
  });

  it('creates a goal for an empty stat without a max key', () => {
    const r = setGoalBound([], 'def', 'min', 300, []);
    expect(r).toEqual([{ stat: 'def', min: 300, enabled: true }]);
    expect('max' in r[0]).toBe(false);
  });

  it('removes a cleared goal that has no default', () => {
    expect(setGoalBound([ent({ stat: 'def', min: 300 })], 'def', 'min', null, [])).toEqual([]);
  });

  it('puts the default back switched off, and a reload does not re-add it', () => {
    const def = ent({ stat: 'critRate', min: 60, note: G, basis: 'screen' });
    const r = setGoalBound([ent({ stat: 'critRate', min: 65, note: G })], 'critRate', 'min', null, [def]);
    expect(r).toEqual([{ ...def, enabled: false }]);
    const cfg = defaultOptimizerConfig(gd, 'renoa', null);
    const again = withStatGoals(gd, 'renoa', { ...cfg, constraints: r });
    expect(again.constraints.filter((c) => c.stat === 'critRate').every((c) => !c.enabled)).toBe(true);
    expect(again.constraints.find((c) => c.stat === 'critRate')!.min).toBe(60);
  });

  it('a cleared own goal is removed and typed again stays an own goal (never a guide goal)', () => {
    const def = ent({ stat: 'critRate', min: 60, note: G, basis: 'screen' });
    const cleared = setGoalBound([ent({ stat: 'critRate', min: 5 })], 'critRate', 'min', null, [def]);
    expect(cleared).toEqual([{ stat: 'critRate', min: 5, enabled: false }]);
    const typed = setGoalBound(cleared, 'critRate', 'min', 6, [def]);
    expect(typed).toEqual([{ stat: 'critRate', min: 6, enabled: true }]);
    expect(typed[0].note).toBeUndefined();
  });

  it('editing a live goal keeps switched-off goals on the same stat', () => {
    const off = ent({ stat: 'critRate', min: 60, note: G, enabled: false });
    const own = ent({ stat: 'critRate', min: 45 });
    const r = setGoalBound([off, own], 'critRate', 'min', 50, []);
    expect(r).toContainEqual(off);
    expect(r).toContainEqual({ stat: 'critRate', min: 50, enabled: true });
    expect(r).toHaveLength(2);
  });

  it('shows an off goal as a hint and keeps its note when typed into', () => {
    const cs = [ent({ stat: 'hp', min: 700, enabled: false, note: 'N' })];
    expect(goalRowsOf(cs).find((r) => r.stat === 'hp')).toMatchObject({ on: false, hintMin: 700, min: null });
    expect(setGoalBound(cs, 'hp', 'max', 900, [])).toEqual([{ stat: 'hp', max: 900, enabled: true, note: 'N' }]);
  });
});

describe('Optimizer rows and stat goals table (layout round)', () => {
  const saved = (id: string) => (useApp.getState().account.optimizerConfigs[id] as { constraints: ConstraintEntry[] }).constraints;
  const box = (stat: string, b: 'minimum' | 'maximum') => screen.getByRole('spinbutton', { name: `${stat} ${b}` }) as HTMLInputElement;

  async function setup(id: string, constraints?: ConstraintEntry[]) {
    useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    useUi.setState({ ...initialUi, page: 'optimizer', characterId: id, toasts: [], confirmReq: null }, true);
    useResults.setState({ byCharacter: {}, team: null });
    await useApp.getState().init(new MemoryStorageAdapter());
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 60, seed: 7, levels: 'max' }).map((f, i) => ({ ...f, id: `frag-${i}` })));
      st.updateCharacter(id, { owned: true });
      if (constraints) st.setOptimizerConfig(id, { ...defaultOptimizerConfig(gd, id, null), constraints, setRequirement: { mode: 'any' } });
    });
  }

  it('places the panels in two column stacks', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    const kids = (id: string) => Array.from(screen.getByTestId(id).children) as HTMLElement[];
    const cl = kids('fold-opt.character-left');
    expect(cl).toHaveLength(2);
    expect(within(cl[0]).getByTestId('current-build-score')).toBeTruthy();
    expect(cl[1].textContent).toMatch(/^Customize build/);
    const cr = kids('fold-opt.character-right');
    expect(cr).toHaveLength(1);
    expect(cr[0].textContent).toMatch(/^Combat-only bonuses/);
    const fl = kids('fold-opt.filters-left');
    // Round 1.0 C3: Search moved out of the filters row into the right control column, under the Optimize button.
    expect(fl.map((e) => e.textContent ?? '')).toEqual([expect.stringMatching(/^Main stats/)]);
    const control = screen.getByTestId('opt-control');
    expect(within(control).getByText('Search', { selector: 'b' })).toBeTruthy();
    expect(control.querySelector('.opt-control-head [data-testid="opt-run"]')).toBeTruthy();
    expect(control.querySelector('.opt-control-head')!.textContent).not.toMatch(/Results/);
    expect(screen.getByTestId('opt-edit-stat-goals')).not.toHaveAttribute('open');
    expect(within(screen.getByTestId('opt-edit-stat-goals')).getByTestId('goal-table')).toBeTruthy();
    const fr = kids('fold-opt.filters-right');
    expect(fr).toHaveLength(2);
    expect(fr[0].textContent).toMatch(/^Sets/);
    expect(fr[1].textContent).toMatch(/^Which fragments may be used/);
    const rl = screen.getByTestId('opt-relics-pair');
    const a = within(rl).getByTestId('savedata-card');
    const b = within(rl).getByTestId('opt-suggested-relics');
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rl.nextElementSibling?.textContent).toMatch(/^Team buffs/);
    expect(within(screen.getByTestId('opt-results')).queryByTestId('relic-advisor')).toBeNull();
  });

  it('has a table row and Min / Max boxes for all 13 stats', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    const rows = within(screen.getByTestId('goal-table')).getAllByTestId(/^goal-row-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(FINAL_STAT_IDS.map((s) => `goal-row-${s}`));
    for (const s of FINAL_STAT_IDS) for (const b of ['minimum', 'maximum'] as const) expect(box(FINAL_LABEL[s], b)).toBeTruthy();
  });

  it('typing creates a goal and the hint counts it', async () => {
    await setup('renoa', [ent({ stat: 'critRate', min: 5 })]);
    render(<OptimizerPage />);
    fireEvent.change(box('DEF', 'minimum'), { target: { value: '300' } });
    expect(saved('renoa')).toContainEqual({ stat: 'def', min: 300, enabled: true });
    expect(screen.getByTestId('opt-active-goals')).toHaveTextContent('2 required goals');
  });

  it('clearing a guide goal switches it off, keeps its note and Before combat basis when retyped', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '' } });
    const e = saved('renoa').find((c) => c.stat === 'critRate')!;
    expect(e).toMatchObject({ enabled: false, min: 60 });
    expect(e.note).toMatch(/^Potential 7/);
    expect(box('Crit Chance', 'minimum').value).toBe('');
    expect(box('Crit Chance', 'minimum').placeholder).toBe('60');
    expect(screen.getByTestId('goal-tag-critRate').textContent).toContain('off');
    expect(searchConstraints({ constraints: saved('renoa') }).some((c) => c.stat === 'critRate')).toBe(false);
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '65' } });
    const e2 = saved('renoa').find((c) => c.stat === 'critRate')!;
    expect(e2).toMatchObject({ enabled: true, min: 65, note: e.note });
    expect(within(screen.getByTestId('goal-row-critRate')).getByTestId('goal-layer').textContent).toContain('Before combat');
  });

  it('shows an optional goal as a read-only hint, with no switch, and always counts it for ranking', async () => {
    await setup('arabella');
    render(<OptimizerPage />);
    expect(screen.queryByRole('switch', { name: /ATK optional goal/ })).toBeNull();
    expect(screen.queryAllByTestId(/^goal-optional-atk-/)).toHaveLength(0);
    expect(screen.getByTestId('goal-tag-atk')).toBeInTheDocument();
    expect(box('ATK', 'minimum').value).toBe('600');
    // A saved off-state is ignored: the optional goal still counts for ranking, and is still not a search target.
    const cons = defaultOptimizerConfig(gd, 'arabella', null).constraints.map((c) => (c.optional ? { ...c, enabled: false } : c));
    expect(enabledConstraints({ constraints: cons }).some((c) => c.stat === 'atk' && c.optional)).toBe(true);
    expect(searchConstraints({ constraints: cons }).some((c) => c.stat === 'atk' && c.optional)).toBe(false);
  });

  it('merges several required goals on one stat and collapses them on edit', async () => {
    const real = defaultOptimizerConfig(gd, 'arabella', null).constraints;
    const guide = real.find((c) => c.stat === 'atk' && !c.optional)!;
    const opt = real.find((c) => c.stat === 'atk' && c.optional)!;
    await setup('arabella', [{ ...guide, min: 600 }, ent({ stat: 'atk', min: 650 }), { ...opt, min: 700 }]);
    render(<OptimizerPage />);
    expect(box('ATK', 'minimum').value).toBe('650');
    expect(screen.queryAllByTestId(/^goal-optional-atk-/)).toHaveLength(0);
    expect(screen.getByTestId('goal-tag-atk')).toBeInTheDocument();
    fireEvent.change(box('ATK', 'maximum'), { target: { value: '900' } });
    const atk = saved('arabella').filter((c) => c.stat === 'atk');
    expect(atk.filter((c) => !c.optional)).toHaveLength(1);
    expect(atk.find((c) => !c.optional)).toMatchObject({ min: 650, max: 900 });
    expect(atk.filter((c) => c.optional)).toHaveLength(1);
  });

  it('labels the stat layer of a goal and follows the Stats switch', async () => {
    await setup('arabella');
    render(<OptimizerPage />);
    fireEvent.change(box('DEF', 'minimum'), { target: { value: '300' } });
    expect(within(screen.getByTestId('goal-row-atk')).getByTestId('goal-layer').textContent).toContain('Before combat');
    expect(within(screen.getByTestId('goal-row-def')).queryByTestId('goal-layer')).toBeNull();
    act(() => setStatView('screen'));
    expect(screen.queryAllByTestId('goal-layer')).toHaveLength(0);
    expect(screen.getByTestId('goal-basis').textContent).toContain('Before combat');
  });

  it('adds a % suffix only to percentage stats', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    expect(within(screen.getByTestId('goal-row-critRate')).getAllByText('%')).toHaveLength(2);
    expect(within(screen.getByTestId('goal-row-atk')).queryAllByText('%')).toHaveLength(0);
    expect(within(screen.getByTestId('goal-row-egoRecovery')).queryAllByText('%')).toHaveLength(0);
  });

  it('Reset puts the build type goals back', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    fireEvent.change(box('DEF', 'minimum'), { target: { value: '300' } });
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '' } });
    const reset = screen.getByRole('button', { name: 'Reset stat goals' });
    fireEvent.click(reset);
    expect(saved('renoa')).toEqual(defaultOptimizerConfig(gd, 'renoa', null).constraints);
  });

  it('no longer has the old goal editor', async () => {
    await setup('renoa');
    render(<OptimizerPage />);
    expect(screen.queryByTestId('goal-add-max')).toBeNull();
    expect(screen.queryByText('+ at most')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add stat goal/ })).toBeNull();
    expect(screen.queryByLabelText('Enable stat goal')).toBeNull();
    expect(screen.queryByLabelText('Remove this stat goal')).toBeNull();
    expect(document.querySelector('.goal-bound')).toBeNull();
  });
});

describe('FoldRow two column stacks', () => {
  it('puts left and right in their own stacks and hides both when folded', () => {
    render(<FoldRow id="t.cols" title="T" left={<i data-testid="a" />} right={<i data-testid="b" />} />);
    expect(within(screen.getByTestId('fold-t.cols-left')).getByTestId('a')).toBeTruthy();
    expect(within(screen.getByTestId('fold-t.cols-right')).getByTestId('b')).toBeTruthy();
    fireEvent.click(screen.getByTestId('fold-t.cols-toggle'));
    expect(document.querySelector('.fold-cols')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('Fragment editor % suffix', () => {
  beforeEach(() => {
    act(() => useApp.setState({ gd, account: emptyAccount() }));
  });
  const pick = (label: string) => {
    fireEvent.click(screen.getByTestId('sub-stat-0'));
    const o = within(screen.getByRole('listbox')).getAllByRole('option').find((x) => (x.textContent ?? '').trim() === label);
    expect(o).toBeTruthy();
    fireEvent.click(o!);
  };
  it('shows % on percentage sub-stats only', () => {
    render(<FragmentEditor onClose={() => undefined} />);
    pick(gd.statById.critDmg.label);
    expect(screen.getByTestId('sub-value-0').closest('.num-suffix-wrap')!.textContent).toContain('%');
    pick(gd.statById.defFlat.label);
    expect(screen.getByTestId('sub-value-0').closest('.num-suffix-wrap')).toBeNull();
  });
  it('shows % on a percentage main stat only', async () => {
    render(<FragmentEditor onClose={() => undefined} />);
    expect(!!screen.getByTestId('main-value').closest('.num-suffix-wrap')).toBe(gd.statById[gd.slotById.shock.mainStats[0]].percent);
    fireEvent.click(within(screen.getByTestId('slot-seg')).getByRole('button', { name: 'IV' }));
    const pct = gd.slotById.ideal.mainStats.find((s) => gd.statById[s].percent)!;
    await pickSearch(screen.getByTestId('main-stat-select'), pct);
    expect(screen.getByTestId('main-value').closest('.num-suffix-wrap')).not.toBeNull();
  });
});
