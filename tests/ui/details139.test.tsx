// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { BuildDetails, resetDetailsMore } from '@/ui/components/BuildDetails';
import { RollWorthTable } from '@/ui/components/RollWorthTable';
import { vsNowText } from '@/ui/components/ResultsGrid';
import { fmtScore } from '@/ui/format';
import { detailsExpected } from '../helpers/detailsExpected';
import { bestNextRoll, type RollWorth } from '@/domain/calc/scoreExplain';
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
import { fmtGradePct } from '@/ui/format';
import { SLOT_IDS } from '@/domain/types';

// 5.0.139: calmer Details (summary tiles, balanced columns, crit advice in the roll table, bars).
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

async function setup(characterId: string, opts: { advanced?: boolean; goal?: 'damage' } = {}) {
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  resetDetailsMore();
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId, toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.addFragments(generateFragments(gd, { count: 160, seed: 41, levels: 'max' }));
    st.updateCharacter(characterId, { owned: true });
    const base = defaultOptimizerConfig(gd, characterId, gd.profilesByCharacter[characterId][0]);
    st.setOptimizerConfig(characterId, { ...base, objective: opts.goal === 'damage' ? { ...base.objective, kind: 'damage' } : base.objective, constraints: [], setRequirement: { mode: 'any' }, topN: 8, timeLimitSec: 30 });
    if (opts.advanced !== undefined) st.updateSettings({ showAdvancedDetails: opts.advanced });
  });
  vi.spyOn(optimizerClient(), 'runParallel').mockImplementation((req) => ({ promise: Promise.resolve(runSearch(req)), cancel() {} }));
}
beforeEach(() => setup('renoa'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetDetailsMore();
});

async function run() {
  render(<OptimizerPage />);
  fireEvent.click(await screen.findByTestId('opt-run'));
  await screen.findByTestId('opt-results-grid');
  return screen.getByTestId('opt-results-grid');
}
const num = (t: string | null) => parseFloat((t ?? '').replace(/[^\d.\-]/g, ''));

/** Renders the Details of the current build (the best result worn): the "your current build" case. */
async function renderCurrent() {
  await run();
  const stored = useResults.getState().byCharacter.renoa!.report.results[0];
  cleanup();
  act(() => {
    for (const s of SLOT_IDS) if (stored.itemIds[s]) useApp.getState().equip('renoa', stored.itemIds[s]!);
  });
  const row = { index: 0, rank: 1, itemIds: stored.itemIds, sets: [], score: 1, delta: 0, deltaPct: 0, same: true, stats: {}, avgHit: 1, critHit: 1, buildCv: null, goalsMet: 0, goalsTotal: 0, takes: 0, missing: false } as never;
  render(<BuildDetails row={row} characterId="renoa" />);
}

describe('Details tiles and cards (5.0.139)', () => {
  it('the One hit, Crit balance and Build grade cards are gone: their numbers live in tiles', async () => {
    await run();
    const headings = [...document.querySelectorAll('[data-testid="build-details"] section h3')].map((h) => h.textContent);
    for (const gone of ['One hit', 'Crit balance', 'Build grade']) expect(headings).not.toContain(gone);
    expect(document.querySelector('section[data-testid="details-hits"], section[data-testid="details-grade"], section[data-testid="details-crit"]')).toBeNull();
    expect(screen.getByTestId('details-tiles').children.length).toBe(3);
  });

  it('the vs now tile says what the grid says for the same row', async () => {
    const grid = await run();
    const heads = [...grid.querySelectorAll('[role="columnheader"]')].map((h) => h.getAttribute('data-testid'));
    const at = heads.indexOf('result-col-vs');
    expect(at).toBeGreaterThanOrEqual(0);
    const gridText = within(within(grid).getAllByTestId('result-row')[0]).getAllByRole('gridcell')[at].textContent!.trim();
    expect(gridText).toMatch(/^[+−]/);
    expect(screen.getByTestId('details-vsnow').querySelector('.bd-tile-value')!.textContent).toMatch(new RegExp(`^${gridText.replace(/[+.]/g, '\\$&')} [▲▼]$`));
    // one function for both
    expect(vsNowText({ same: true, delta: 0, deltaPct: null }, '')).toBe('now');
    expect(vsNowText({ same: false, delta: -2, deltaPct: -1.25 }, '')).toBe('−1.3%');
  });

  it('the current build says "Current build" with no arrow', async () => {
    await renderCurrent();
    expect(screen.getByTestId('details-vsnow').querySelector('.bd-tile-value')!.textContent).toBe('Current build');
  });

  it('the grade tile shows the label and percent, with the 80 / 20 line in its tip', async () => {
    await run();
    const tile = screen.getByTestId('details-grade');
    // the exact grade and percent buildRank gives this result's build (never a pattern)
    const { rank } = detailsExpected('renoa');
    expect(rank).not.toBeNull();
    expect(tile.querySelector('.bd-tile-value .grade-mark')).toHaveAttribute('data-grade', rank!.rank);
    expect(tile.querySelector('.bd-tile-value')!.textContent).toBe(rank!.label);
    expect(tile.querySelector('.bd-tile-sub')!.textContent).toBe(fmtGradePct(rank!.percent));
    act(() => tile.querySelector<HTMLElement>('.tip')!.focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Build grade = 80% from the pieces/);
  });
});

describe('Details tile numbers (5.0.139 fix round)', () => {
  it('the Average, Normal and Crit hit tile numbers are maxHit of this build, as formatted', async () => {
    await run();
    const { hit } = detailsExpected('renoa');
    expect(screen.getByTestId('details-hit-average').textContent).toBe(fmtScore(hit.average, ''));
    expect(screen.getByTestId('details-hit-normal').textContent).toBe(fmtScore(hit.normal, ''));
    expect(screen.getByTestId('details-hit-crit').textContent).toBe(fmtScore(hit.crit, ''));
  });

  it('the score tile of a goal without hit numbers shows the row score exactly as the grid does', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('mika');
    const grid = await run();
    const heads = [...grid.querySelectorAll('[role="columnheader"]')].map((h) => h.getAttribute('data-testid'));
    const at = heads.indexOf('result-col-score');
    expect(at).toBeGreaterThanOrEqual(0);
    const gridText = within(within(grid).getAllByTestId('result-row')[0]).getAllByRole('gridcell')[at].textContent!.trim();
    expect(screen.getByTestId('details-score').querySelector('.bd-tile-value')!.textContent).toBe(gridText);
  });

  it('the tiles say how many they are (4 across when wide and 2 x 2 otherwise, never 3 + 1; 3 across or one column)', async () => {
    await run();
    const tiles = screen.getByTestId('details-tiles');
    expect(tiles).toHaveAttribute('data-count', String(tiles.children.length));
    // Round 1.0: the Next crit roll tile moved into the "What this build needs next" card, so three tiles remain.
    expect(tiles.children.length).toBe(3);
  });
});

describe('Details columns (5.0.139)', () => {
  it('another build with advanced on: both columns, class two', async () => {
    await run();
    expect(screen.getByTestId('details-left')).toBeInTheDocument();
    expect(screen.getByTestId('details-right')).toBeInTheDocument();
    expect(screen.getByTestId('details-grid').className).toContain('two');
  });

  it('another build with advanced off: only Now, one column, no empty wrapper', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('renoa', { advanced: false });
    await run();
    expect(screen.getByTestId('details-left')).toBeInTheDocument();
    expect(screen.queryByTestId('details-right')).toBeNull();
    expect(screen.getByTestId('details-grid').className).not.toContain('two');
  });

  it('the current build with advanced on: damage split left, roll table right, class two', async () => {
    await renderCurrent();
    expect(within(screen.getByTestId('details-left')).getByTestId('details-parts')).toBeInTheDocument();
    expect(within(screen.getByTestId('details-right')).getByTestId('details-worth')).toBeInTheDocument();
    expect(screen.getByTestId('details-grid').className).toContain('two');
    expect(screen.queryByTestId('result-diff')).toBeNull();
  });

  it('the current build with advanced off: tiles only (and the toggle), no grid at all', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('renoa', { advanced: false });
    await renderCurrent();
    expect(screen.getByTestId('details-tiles')).toBeInTheDocument();
    expect(screen.getByTestId('details-more')).toBeInTheDocument();
    for (const id of ['details-grid', 'details-left', 'details-right']) expect(screen.queryByTestId(id)).toBeNull();
  });
});

describe('Roll table crit line and bars (5.0.139)', () => {
  it('a damage kit goal ends the table with the best next roll; the Damage goal and a support get one too', async () => {
    await run();
    const line = screen.getByTestId('roll-worth-crit');
    expect(line.tagName).toBe('TR');
    expect(line.closest('tfoot')).not.toBeNull();
    expect(line.textContent).toMatch(/^Best next roll: .+ damage$/);
    cleanup();
    vi.restoreAllMocks();
    await setup('renoa', { goal: 'damage' });
    await run();
    expect(screen.getByTestId('roll-worth')).toBeInTheDocument();
    expect(screen.getByTestId('roll-worth-crit').textContent).toMatch(/^Best next roll: .+ damage$/);
    cleanup();
    vi.restoreAllMocks();
    await setup('mika');
    await run();
    expect(screen.getByTestId('roll-worth-crit').textContent).toMatch(/^Best next roll: .+ (shield \/ heal|max HP|build score|damage)$/);
  });

  it('the line is built from the first-place rows of the sub-stat priority', () => {
    const best = bestNextRoll(
      [
        { stat: 'critRate', roll: 1.6, delta: 1, deltaPct: 1.24, base: 10, why: '' },
        { stat: 'critDmg', roll: 3.2, delta: 1, deltaPct: 0.97, base: 10, why: '' },
      ] as RollWorth[],
      { kind: 'weighted', basis: 'kit', weights: {} } as never,
    );
    expect(best?.stats.map((r) => r.stat)).toEqual(['critRate']);
  });

  it('bar widths are proportional to the best row (best = 100%)', () => {
    const rows = [
      { stat: 'atkFlat', roll: 6.5, delta: 4, deltaPct: 4, base: 100, why: '' },
      { stat: 'atkPct', roll: 5, delta: 2, deltaPct: 2, base: 100, why: '' },
      { stat: 'critDmg', roll: 3.2, delta: 1, deltaPct: 1, base: 100, why: '' },
    ] as RollWorth[];
    render(<RollWorthTable rows={rows} />);
    const widths = rows.map((r) => parseFloat(screen.getByTestId(`roll-worth-${r.stat}`).querySelector<HTMLElement>('.rw-bar > div')!.style.width));
    expect(widths).toEqual([100, 50, 25]);
    expect(num(screen.getByTestId('roll-worth-atkFlat').querySelectorAll('td')[3].textContent)).toBe(4);
  });
});
