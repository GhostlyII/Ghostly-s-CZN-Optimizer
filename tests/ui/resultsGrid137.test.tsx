// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { optimizerClient } from '@/domain/optimizer/client';
import { runSearch } from '@/domain/optimizer/search';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { isAscending, nextSort, resultColumns, sortedRows, DEFAULT_SORT, ResultsGrid, setsColumnWidth } from '@/ui/components/ResultsGrid';
import type { ResultRow } from '@/domain/optimizer/resultRows';

// 5.0.137: the Optimizer results grid (sortable, heat-coloured) with the selected build pinned on top.
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const N = 12;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

beforeEach(async () => {
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'renoa', toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.addFragments(generateFragments(gd, { count: 160, seed: 41, levels: 'max' }));
    st.updateCharacter('renoa', { owned: true });
    st.setOptimizerConfig('renoa', { ...defaultOptimizerConfig(gd, 'renoa', null), constraints: [], setRequirement: { mode: 'any' }, topN: N, timeLimitSec: 30 });
  });
  vi.spyOn(optimizerClient(), 'runParallel').mockImplementation((req) => ({ promise: Promise.resolve(runSearch(req)), cancel() {} }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function run() {
  render(<OptimizerPage />);
  fireEvent.click(await screen.findByTestId('opt-run'));
  await screen.findByTestId('opt-results-grid');
  return screen.getByTestId('opt-results-grid');
}

const rowsOf = (grid: HTMLElement) => within(grid).getAllByTestId('result-row');
const cells = (row: HTMLElement) => within(row).getAllByRole('gridcell');
// Column order for renoa (a kit goal): rank, tick, sets, score, vs now, atk, crit rate, crit dmg, element dmg, def, hp, avg hit, crit hit, goals, takes.
const COL = { score: 3, atk: 5, critRate: 6, critDmg: 7 };
const num = (row: HTMLElement, col: number) => parseFloat((cells(row)[col].textContent ?? '').replace(/[^\d.\-]/g, ''));

describe('Optimizer results grid (5.0.137)', () => {
  it('shows one row per result with the count, and pins the first result on top', async () => {
    const grid = await run();
    const rows = rowsOf(grid);
    expect(rows.length).toBe(N);
    expect(rows[0].getAttribute('data-result-index')).toBe('0');
    expect(screen.getByTestId('opt-grid-count')).toHaveTextContent(`${N} builds`);
    expect(rows[0].getAttribute('aria-selected')).toBe('true');
    expect(rows[1].getAttribute('aria-selected')).toBe('false');
    const pinned = screen.getByTestId('result-card');
    expect(pinned.querySelector('.result-rank')).toHaveTextContent('1');
    expect(within(pinned).getByTestId('result-equip')).toBeInTheDocument();
    expect(within(pinned).getByTestId('result-guided')).toBeInTheDocument();
    expect(within(pinned).getByTestId('result-more')).toBeInTheDocument();
    // 5.0.137 Phase C: the Details (full table included) are open by default, below the grid; the toggle hides and shows them.
    expect(screen.getByTestId('result-details')).toBeInTheDocument();
    fireEvent.click(within(pinned).getByTestId('result-details-toggle'));
    expect(screen.queryByTestId('result-details')).toBeNull();
    fireEvent.click(within(pinned).getByTestId('result-details-toggle'));
    expect(screen.getByTestId('result-details')).toBeInTheDocument();
  });

  it('a header click sorts best first, then worst first, and # restores the search order', async () => {
    const grid = await run();
    expect(screen.queryByTestId('opt-sort-note')).toBeNull();
    fireEvent.click(screen.getByTestId('result-col-stat-critDmg'));
    let vals = rowsOf(grid).map((r) => num(r, COL.critDmg));
    expect(vals).toEqual([...vals].sort((a, b) => b - a));
    expect(screen.getByTestId('result-col-stat-critDmg').getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByTestId('opt-sort-note')).toHaveTextContent("Sorted by Crit DMG. # is the search's rank by Score.");
    fireEvent.click(screen.getByTestId('result-col-stat-critDmg'));
    vals = rowsOf(grid).map((r) => num(r, COL.critDmg));
    expect(vals).toEqual([...vals].sort((a, b) => a - b));
    expect(screen.getByTestId('result-col-stat-critDmg').getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(screen.getByTestId('result-col-rank'));
    expect(rowsOf(grid).map((r) => r.getAttribute('data-result-index'))).toEqual(Array.from({ length: N }, (_, i) => String(i)));
    expect(screen.queryByTestId('opt-sort-note')).toBeNull();
  });

  it('heat: one accent colour, strongest on the best value, which is bold', async () => {
    const grid = await run();
    const rows = rowsOf(grid);
    const scores = rows.map((r) => num(r, COL.score));
    const best = Math.max(...scores);
    const worst = Math.min(...scores);
    expect(best).toBeGreaterThan(worst);
    const bestCell = cells(rows[scores.indexOf(best)])[COL.score];
    const worstCell = cells(rows[scores.indexOf(worst)])[COL.score];
    expect(bestCell.getAttribute('data-heat')).toBe('1.00');
    expect(bestCell.className).toContain('rg-best');
    expect(bestCell.style.background).toContain('var(--heat)');
    expect(bestCell.style.background).toContain('45%');
    expect(worstCell.getAttribute('data-heat')).toBe('0.00');
    expect(worstCell.className).not.toContain('rg-best');
    // No red/green: only the heat token is used for the heat.
    for (const r of rows) for (const c of cells(r)) expect(c.style.background).not.toMatch(/\bred\b|green|#[0-9a-f]{3,6}|rgba?\(/i);
    // No heat on #, the tick, or the sets.
    for (const i of [0, 1, 2]) expect(cells(rows[0])[i].getAttribute('data-heat')).toBeNull();
  });

  it('headings keep their full words (they wrap, never cut off) and the Sets cell shows every set as name and count (5.0.138), with the full list in its title', async () => {
    const grid = await run();
    expect(screen.getByTestId('result-col-stat-critRate')).toHaveTextContent('Crit Chance');
    expect(screen.getByTestId('result-col-stat-critRate').title).toContain('Crit Chance');
    for (const r of rowsOf(grid)) {
      const sets = cells(r)[2];
      // This run asks for no set effects, so most rows have none ("-"); any set that is there shows its name and count.
      if (sets.querySelector('.set-badge')) expect(sets.title).toMatch(/×\d/);
    }
    expect(within(rowsOf(grid)[0]).getByTestId('result-row-details')).toBeInTheDocument();
  });

  it('5.0.138: the Sets cell shows icon, name and ×count for every set (not capped at three), separated by " · ", with the full list in the title', () => {
    const sets = gd.sets.slice(0, 4).map((s, i) => ({ setId: s.id, count: i % 2 ? 2 : 4 }));
    const cols = resultColumns('passion', true);
    render(<ResultsGrid rows={[fake(0, { sets })]} allRows={[fake(0, { sets })]} columns={cols} sort={DEFAULT_SORT} onSort={() => {}} selected={0} onSelect={() => {}} ticked={[]} onTick={() => {}} unit="" />);
    const cell = cells(screen.getByTestId('result-row'))[2];
    expect(cell.querySelectorAll('.set-badge')).toHaveLength(4);
    expect(cell.textContent).toBe(sets.map((s) => `${gd.setById[s.setId].name}×${s.count}`).join(' · '));
    expect(cell.title).toBe(sets.map((s) => `${gd.setById[s.setId].name} ×${s.count}`).join(' · '));
    expect(cols.find((c) => c.key === 'sets')!.width).toMatch(/^minmax\(2\d\dpx/);
  });

  it('5.0.138: the Sets column is sized to the longest sets text (180-460 px), so two long names are not cut', () => {
    const long = gd.sets.slice().sort((a, b) => b.name.length - a.name.length).slice(0, 2);
    const sets = long.map((s) => ({ setId: s.id, count: 2 }));
    const est = setsColumnWidth([long.map((s) => ({ name: s.name, count: 2 }))]);
    // a text of N characters needs more than N x 5 px plus the icons: the estimate is not just the floor
    expect(est).toBeGreaterThan(long.reduce((n, s) => n + s.name.length * 5, 0));
    expect(est).toBeGreaterThanOrEqual(180);
    expect(est).toBeLessThanOrEqual(460);
    expect(setsColumnWidth([])).toBe(180);
    expect(setsColumnWidth([Array.from({ length: 6 }, () => ({ name: 'A very long set name indeed', count: 2 }))])).toBe(460);
    const rows = [fake(0, { sets })];
    render(<ResultsGrid rows={rows} allRows={rows} columns={resultColumns('passion', true)} sort={DEFAULT_SORT} onSort={() => {}} selected={0} onSelect={() => {}} ticked={[]} onTick={() => {}} unit="" />);
    const template = screen.getAllByRole('row')[0].style.gridTemplateColumns.split(' ');
    expect(template[2]).toBe(`${est}px`);
  });

  it('the # heading reads ascending (search order) and says what # means', async () => {
    await run();
    expect(screen.getByTestId('result-col-rank').getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getByTestId('result-col-rank').title).toContain('search');
  });

  it("keeps the run's own result count; a restored run that was cut says so, an uncut one does not", async () => {
    await run();
    const run0 = useResults.getState().byCharacter.renoa!;
    expect(run0.topN).toBe(N);
    expect(screen.getByTestId('opt-grid-count')).not.toHaveTextContent('After a restart');
    act(() => useResults.getState().setRun('renoa', { ...run0, restored: true, topN: 50 }));
    expect(screen.getByTestId('opt-grid-count')).toHaveTextContent('After a restart the last run shows its top 10.');
    act(() => useResults.getState().setRun('renoa', { ...run0, restored: true, topN: N }));
    expect(screen.getByTestId('opt-grid-count')).not.toHaveTextContent('After a restart');
    act(() => useResults.getState().setRun('renoa', { ...run0, restored: true, topN: undefined }));
    expect(screen.getByTestId('opt-grid-count')).not.toHaveTextContent('After a restart');
  });

  it('selecting a row pins that build on top', async () => {
    const grid = await run();
    const pinnedRank = () => screen.getByTestId('result-card').querySelector('.result-rank')!.textContent;
    const pinnedScore = () => screen.getByTestId('result-score').textContent;
    const rows = rowsOf(grid);
    const before = pinnedScore();
    fireEvent.click(rows[3]);
    expect(pinnedRank()).toBe('4');
    expect(rowsOf(grid)[3].getAttribute('aria-selected')).toBe('true');
    expect(rowsOf(grid)[0].getAttribute('aria-selected')).toBe('false');
    expect(pinnedScore()).toBe(cells(rowsOf(grid)[3])[COL.score].textContent);
    expect(pinnedScore()).not.toBe(before);
    // The pinned pieces follow the selected row (same pieces as that result, in every slot).
    const pinned = within(screen.getByTestId('result-card'));
    const stored = useResults.getState().byCharacter.renoa!.report.results;
    const inv = useApp.getState().account.inventory;
    const textBefore = pinned.getByTestId('slot-grid').textContent;
    fireEvent.click(rowsOf(grid)[5]);
    expect(pinned.getByTestId('slot-grid').textContent).not.toBe(textBefore);
    for (const [slot, id] of Object.entries(stored[5].itemIds)) {
      const f = inv.find((x) => x.id === id)!;
      const t = pinned.getByTestId(`slot-card-${slot}`).textContent ?? '';
      expect(t).toContain(gd.statById[f.mainStat.stat].label);
      expect(t).toContain(`+${f.level}`);
      for (const s of f.substats) expect(t).toContain(gd.statById[s.stat].label);
    }
  });

  it('Up and Down move the selection through the rows as shown, Enter compares the selected row', async () => {
    const grid = await run();
    fireEvent.click(screen.getByTestId('result-col-stat-critDmg'));
    const box = screen.getByTestId('opt-results-kb');
    box.focus();
    const order = rowsOf(grid).map((r) => r.getAttribute('data-result-index'));
    fireEvent.click(rowsOf(grid)[0]);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.querySelector('.kb-on')!.getAttribute('data-result-index')).toBe(order[1]);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.querySelector('.kb-on')!.getAttribute('data-result-index')).toBe(order[2]);
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(box.querySelector('.kb-on')!.getAttribute('data-result-index')).toBe(order[1]);
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(useUi.getState().page).toBe('compare'));
    expect(useUi.getState().compare?.right).toBe(`result:${order[1]}`);
  });

  it('compare ticks: one against the current build, two against each other, a third drops the oldest', async () => {
    const grid = await run();
    const tick = (i: number) => fireEvent.click(within(grid).getByTestId(`opt-compare-tick-${i}`));
    tick(2);
    expect(screen.getByTestId('opt-compare-bar')).toHaveTextContent('Result #3 against your current build');
    tick(4);
    expect(screen.getByTestId('opt-compare-bar')).toHaveTextContent('Result #3 against result #5');
    tick(6);
    expect(screen.getByTestId('opt-compare-bar')).toHaveTextContent('Result #5 against result #7');
    // Ticking does not move the selection.
    expect(rowsOf(grid)[0].getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByTestId('opt-compare-go'));
    await waitFor(() => expect(useUi.getState().page).toBe('compare'));
    expect(useUi.getState().compare).toMatchObject({ left: 'result:4', right: 'result:6' });
  });

  it('virtualises long lists: only the rows near the window are in the page', async () => {
    act(() => {
      useApp.getState().addFragments(generateFragments(gd, { count: 300, seed: 42, levels: 'max', idPrefix: 'more' }));
      useApp.getState().setOptimizerConfig('renoa', { ...defaultOptimizerConfig(gd, 'renoa', null), constraints: [], setRequirement: { mode: 'any' }, topN: 200, timeLimitSec: 30 });
    });
    const grid = await run();
    expect(screen.getByTestId('opt-grid-count')).toHaveTextContent('200 builds');
    // With no layout in jsdom the grid shows its first rows only (never all 200 at once).
    expect(rowsOf(grid).length).toBeLessThanOrEqual(30);
    expect(rowsOf(grid)[0].getAttribute('data-result-index')).toBe('0');
  }, 30000);
});

const fake = (i: number, o: Partial<ResultRow>): ResultRow => ({
  index: i, rank: i + 1, itemIds: {}, sets: [], score: 100 - i, delta: 0, deltaPct: 0, same: false,
  stats: { atk: 0, critRate: 0, critDmg: 0, def: 0, hp: 0, passionDmg: 0 } as ResultRow['stats'],
  avgHit: 1, critHit: 2, buildCv: null, goalsMet: 1, goalsTotal: 1, takes: 0, missing: false, ...o,
});

describe('Results grid helpers (5.0.137 fixes)', () => {
  it('every column puts its better values first on the first click: fewest Takes first, highest Crit DMG first', () => {
    const cols = resultColumns('passion', true);
    const rows = [fake(0, { takes: 2 }), fake(1, { takes: 0 }), fake(2, { takes: 1 })];
    const takes = sortedRows(rows, cols, nextSort(DEFAULT_SORT, 'takes'));
    expect(takes.map((r) => r.takes)).toEqual([0, 1, 2]);
    expect(isAscending(cols.find((c) => c.key === 'takes'), nextSort(DEFAULT_SORT, 'takes'))).toBe(true);
    expect(sortedRows(rows, cols, nextSort(nextSort(DEFAULT_SORT, 'takes'), 'takes')).map((r) => r.takes)).toEqual([2, 1, 0]);
    const cd = [fake(0, { stats: { critDmg: 150 } as ResultRow['stats'] }), fake(1, { stats: { critDmg: 200 } as ResultRow['stats'] })];
    expect(sortedRows(cd, cols, nextSort(DEFAULT_SORT, 'stat-critDmg')).map((r) => r.index)).toEqual([1, 0]);
  });

  it('heat ranks the value as shown: cells that read the same share one strength', () => {
    const cols = resultColumns('passion', true);
    const atk = cols.find((c) => c.key === 'stat-atk')!;
    const crit = cols.find((c) => c.key === 'stat-critRate')!;
    expect(atk.heatValue!(fake(0, { stats: { atk: 1000.2 } as ResultRow['stats'] }))).toBe(atk.heatValue!(fake(1, { stats: { atk: 999.6 } as ResultRow['stats'] })));
    expect(crit.heatValue!(fake(0, { stats: { critRate: 60.01 } as ResultRow['stats'] }))).toBe(crit.heatValue!(fake(1, { stats: { critRate: 59.96 } as ResultRow['stats'] })));
  });

  it('hit columns name the one-card-hit basis', () => {
    const cols = resultColumns('passion', true);
    for (const k of ['avgHit', 'critHit']) expect(cols.find((c) => c.key === k)!.tooltip).toContain('Estimated damage for one hit with a 100% damage multiplier and combat bonuses active, before enemy defense. Excludes Extra Attack and damage-over-time bonuses.');
  });
});
