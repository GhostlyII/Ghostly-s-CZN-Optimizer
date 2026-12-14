// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { BuildDetails } from '@/ui/components/BuildDetails';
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
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { SOURCE_STATS } from '@/domain/calc/statSources';
import { SLOT_IDS } from '@/domain/types';
import { fmtFinal } from '@/ui/format';

// 5.0.137 Phase C2: Details below the results grid.
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const N = 8;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

async function setup(characterId: string, profileIndex = 0, guide = false) {
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId, toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.addFragments(generateFragments(gd, { count: 160, seed: 41, levels: 'max' }));
    st.updateCharacter(characterId, { owned: true });
    const base = defaultOptimizerConfig(gd, characterId, gd.profilesByCharacter[characterId][profileIndex]);
    st.setOptimizerConfig(characterId, { ...base, objective: guide ? { ...base.objective, kind: 'weighted', basis: 'guide' } : base.objective, constraints: [], setRequirement: { mode: 'any' }, topN: N, timeLimitSec: 30 });
  });
  vi.spyOn(optimizerClient(), 'runParallel').mockImplementation((req) => ({ promise: Promise.resolve(runSearch(req)), cancel() {} }));
}
beforeEach(() => setup('renoa'));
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

describe('Build details below the grid (5.0.137)', () => {
  it('is open by default, below the grid, and the toggle (kept for the session) shows and hides it', async () => {
    const grid = await run();
    const details = screen.getByTestId('build-details');
    expect(details).toHaveTextContent('Details of result #1');
    // Below the grid in the page, not inside the pinned panel.
    expect(grid.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByTestId('result-card')).queryByTestId('build-details')).toBeNull();
    for (const id of ['result-diff', 'details-hits', 'details-parts', 'details-worth', 'details-sources', 'details-grade', 'result-details']) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByTestId('roll-worth')).toBeInTheDocument();
    const toggle = within(screen.getByTestId('result-card')).getByTestId('result-details-toggle');
    fireEvent.click(toggle);
    expect(screen.queryByTestId('build-details')).toBeNull();
    // The choice is remembered: the page opens again with Details hidden.
    cleanup();
    await run();
    expect(screen.queryByTestId('build-details')).toBeNull();
    fireEvent.click(within(screen.getByTestId('result-card')).getByTestId('result-details-toggle'));
    expect(screen.getByTestId('build-details')).toBeInTheDocument();
  });

  it('follows the selected row, and the row "i" selects it and opens the Details', async () => {
    const grid = await run();
    fireEvent.click(rowsOf(grid)[3]);
    expect(screen.getByTestId('build-details')).toHaveTextContent('Details of result #4');
    fireEvent.click(within(screen.getByTestId('result-card')).getByTestId('result-details-toggle'));
    expect(screen.queryByTestId('build-details')).toBeNull();
    fireEvent.click(within(rowsOf(grid)[5]).getByTestId('result-row-details'));
    expect(screen.getByTestId('build-details')).toHaveTextContent('Details of result #6');
    expect(rowsOf(grid)[5].getAttribute('aria-selected')).toBe('true');
  });

  it('Now -> this build: every changed number has a sign, an arrow and a colour class; unchanged rows are muted with no change text', async () => {
    const grid = await run();
    fireEvent.click(rowsOf(grid)[2]);
    const diff = screen.getByTestId('result-diff');
    expect(diff).toHaveTextContent('Now ➤ this build');
    const goal = within(diff).getByTestId('result-diff-goal');
    expect(goal).toHaveTextContent('Average hit');
    let changed = 0;
    for (const stat of SOURCE_STATS(gd.characterById.renoa.attribute)) {
      const row = within(diff).getByTestId(`result-diff-${stat}`);
      const cell = row.querySelectorAll('td')[3];
      const dir = cell.getAttribute('data-dir');
      if (dir === 'same') {
        expect(cell.textContent).toBe('');
        expect(row.className).toContain('muted');
      } else {
        changed++;
        expect(cell.textContent).toMatch(dir === 'up' ? /^\+.+ ▲$/ : /^−.+ ▼$/);
        expect(cell.className).toContain(dir === 'up' ? 'pos' : 'neg');
      }
    }
    expect(changed).toBeGreaterThan(0);
  });

  it('where each bonus comes from: every stat ends in the In combat value of this build', async () => {
    const grid = await run();
    fireEvent.click(rowsOf(grid)[1]);
    const st = useApp.getState();
    const stored = useResults.getState().byCharacter.renoa!.report.results[1];
    const frags = SLOT_IDS.map((s) => st.account.inventory.find((f) => f.id === stored.itemIds[s])).filter((f): f is NonNullable<typeof f> => !!f);
    const p = prepareCharacter(gd, 'renoa', st.account.characters.renoa ?? defaultCharacterState(gd, 'renoa'), st.account.settings, st.account.partners);
    const stats = computeBuildStats(gd, p, frags);
    for (const stat of SOURCE_STATS(gd.characterById.renoa.attribute)) {
      expect(screen.getByTestId(`details-sources-total-${stat}`).textContent).toBe(fmtFinal(stat, stats.finals[stat]));
    }
  });

  it('shows the one hit and the damage split for a kit goal, with the spec footnote', async () => {
    await run();
    // 5.0.139: the one-hit card became a tile (Average hit big, Normal and Crit under it, the crit chance in its tip).
    const tile = screen.getByTestId('details-hits');
    expect(tile).toHaveTextContent('Average hit');
    expect(tile).toHaveTextContent('Normal');
    expect(tile).toHaveTextContent('Crit');
    expect(screen.getByTestId('details-hit-average').textContent).toBe(within(screen.getByTestId('result-diff-goal')).getAllByRole('cell')[2].textContent);
    const tip = tile.querySelector<HTMLElement>('.tip')!;
    act(() => tip.focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Crit chance [\d.]+%, capped at 100%/);
    expect(screen.getByTestId('details-hits-note')).toHaveTextContent('Estimated damage for one hit with a 100% damage multiplier and combat bonuses active, before enemy defense. Excludes Extra Attack and damage-over-time bonuses.');
    expect(screen.getByTestId('details-parts')).toBeInTheDocument();
    expect(screen.getByTestId('details-parts-total')).toBeInTheDocument();
  });

  it('a guide-basis build hides the hits and the damage split and says why', async () => {
    cleanup();
    vi.restoreAllMocks();
    // Mika opens on the Shield / Heal goal now (game round, 2026-12-05): no hits and no damage split, and the note names that value.
    await setup('mika');
    await run();
    expect(screen.getByTestId('build-details')).toBeInTheDocument();
    expect(screen.queryByTestId('details-hits')).toBeNull();
    expect(screen.queryByTestId('details-parts')).toBeNull();
    expect(screen.getByTestId('details-basis-note')).toHaveTextContent('This build is scored by its Shield / Heal value, not by a damage number.');
    cleanup();
    vi.restoreAllMocks();
    // The weighted goal on a stat order is still a guide-basis score.
    await setup('mika', 0, true);
    await run();
    expect(screen.queryByTestId('details-hits')).toBeNull();
    expect(screen.queryByTestId('details-parts')).toBeNull();
    expect(screen.getByTestId('details-basis-note')).toHaveTextContent("This build is scored by this build's stat order, not by a damage number.");
    // The score row replaces the hit row in the comparison.
    expect(screen.getByTestId('result-diff-goal')).toHaveTextContent('Score');
  });

  it('when the selected result is the current build, there is no Now card at all (5.0.138; the heading says it) and the rest stays', async () => {
    await run();
    const stored = useResults.getState().byCharacter.renoa!.report.results[0];
    cleanup();
    act(() => {
      for (const s of SLOT_IDS) if (stored.itemIds[s]) useApp.getState().equip('renoa', stored.itemIds[s]!);
    });
    const row = { index: 0, rank: 1, itemIds: stored.itemIds, sets: [], score: 1, delta: 0, deltaPct: 0, same: true, stats: {}, avgHit: 1, critHit: 1, buildCv: null, goalsMet: 0, goalsTotal: 0, takes: 0, missing: false } as never;
    render(<BuildDetails row={row} characterId="renoa" />);
    expect(screen.getByTestId('build-details')).toHaveTextContent('(your current build)');
    expect(screen.queryByTestId('result-diff')).toBeNull();
    expect(screen.queryByTestId('result-diff-goal')).toBeNull();
    expect(screen.getByTestId('details-hits')).toBeInTheDocument();
    expect(screen.getByTestId('details-worth')).toBeInTheDocument();
  });
});

describe('pinned strip height (5.0.137)', () => {
  it('is published as --pinned-h on the results column, for the Details scroll margin', async () => {
    await run();
    const col = screen.getByTestId('opt-results');
    expect(col.style.getPropertyValue('--pinned-h')).toMatch(/^\d+px$/);
  });
});
