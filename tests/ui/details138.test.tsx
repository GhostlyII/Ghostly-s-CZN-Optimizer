// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { resetDetailsMore } from '@/ui/components/BuildDetails';
import { RollWorthTable, bestNextRollText } from '@/ui/components/RollWorthTable';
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
import { critValue } from '@/domain/calc/critValue';
import { detailsExpected } from '../helpers/detailsExpected';
import type { RollWorth } from '@/domain/calc/scoreExplain';
import type { ObjectiveConfig } from '@/domain/calc/objectives';

// 5.0.138: Details layout (two stacks / one column), "More details", roll table wording, crit balance, Build CV column.
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const N = 8;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

async function setup(characterId: string, opts: { advanced?: boolean; goal?: 'damage' | 'guide' } = {}) {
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
    st.setOptimizerConfig(characterId, { ...base, objective: opts.goal === 'damage' ? { ...base.objective, kind: 'damage' } : opts.goal === 'guide' ? { ...base.objective, kind: 'weighted', basis: 'guide' } : base.objective, constraints: [], setRequirement: { mode: 'any' }, topN: N, timeLimitSec: 30 });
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
const rowsOf = (grid: HTMLElement) => within(grid).getAllByTestId('result-row');
const num = (t: string | null) => parseFloat((t ?? '').replace(/[^\d.\-]/g, ''));

describe('Details layout (5.0.138)', () => {
  it('two columns for another build: Now, the damage split and the set effects on the left, the roll table alone on the right; sources and the full table across below the grid', async () => {
    await run();
    const left = screen.getByTestId('details-left');
    const right = screen.getByTestId('details-right');
    expect(within(left).getByTestId('result-diff')).toBeInTheDocument();
    for (const id of ['result-diff', 'details-parts', 'details-sets']) expect(within(left).getByTestId(id)).toBeInTheDocument();
    expect(within(right).getByTestId('details-worth')).toBeInTheDocument();
    for (const id of ['details-parts', 'details-sets']) expect(within(right).queryByTestId(id)).toBeNull();
    // The summary tiles are not cards in a column: they sit above the grid.
    for (const id of ['details-hits', 'details-vsnow', 'details-grade']) {
      const el = screen.getByTestId(id);
      expect(left.contains(el) || right.contains(el)).toBe(false);
      expect(screen.getByTestId('details-tiles').contains(el)).toBe(true);
    }
    expect(screen.getByTestId('details-grid').className).toContain('two');
    for (const id of ['details-sources', 'result-details']) {
      const el = screen.getByTestId(id);
      expect(screen.getByTestId('details-grid').contains(el)).toBe(false);
      expect(el.className).toContain('bd-wide');
    }
    // The details hold: head, tiles, note, grid, then the full-width cards.
    const kids = [...screen.getByTestId('build-details').children].map((c) => c.getAttribute('data-testid') ?? c.className);
    expect(kids).toEqual(['bd-head', 'details-tiles', 'details-hits-note', 'details-needs', 'details-grid', 'details-sources', 'result-details']);
  });

  it('below 1600 px the cards read in one column in document order: Now, damage split, set effects, roll table, bonus sources, stats table', async () => {
    await run();
    const ids = ['result-diff', 'details-parts', 'details-sets', 'details-worth', 'details-sources', 'result-details'];
    const els = ids.map((id) => screen.getByTestId(id));
    for (let i = 1; i < els.length; i++) expect(els[i - 1].compareDocumentPosition(els[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No order classes any more: the DOM order is the reading order.
    expect(document.querySelector('[class*="bd-o"]')).toBeNull();
  });

  it('with Show advanced details off the tiles and Now stay; "More details" (a button in the title row, Enter / Space) reveals the rest and is remembered', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('renoa', { advanced: false });
    const user = userEvent.setup();
    await run();
    expect(screen.getByTestId('result-diff')).toBeInTheDocument();
    for (const id of ['details-hits', 'details-vsnow', 'details-grade']) expect(screen.getByTestId(id)).toBeInTheDocument();
    for (const id of ['details-parts', 'details-sets', 'details-worth', 'details-sources', 'result-details']) expect(screen.queryByTestId(id)).toBeNull();
    // Only Now is shown, so the grid has one side and no "two" class.
    expect(screen.getByTestId('details-grid').className).not.toContain('two');
    expect(screen.queryByTestId('details-right')).toBeNull();
    const more = screen.getByTestId('details-more');
    expect(more.tagName).toBe('BUTTON');
    expect(more.parentElement!.className).toContain('bd-head');
    expect(more).toHaveTextContent('More details');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.focus();
    await user.keyboard('{Enter}');
    for (const id of ['details-parts', 'details-worth', 'details-sources', 'result-details']) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByTestId('details-more').getAttribute('aria-expanded')).toBe('true');
    // Remembered for the session: a fresh render of the page opens with the rest shown.
    cleanup();
    await run();
    expect(screen.getByTestId('details-worth')).toBeInTheDocument();
    // Space closes it again.
    screen.getByTestId('details-more').focus();
    await user.keyboard(' ');
    expect(screen.queryByTestId('details-worth')).toBeNull();
    expect(screen.getByTestId('details-more')).toHaveTextContent('More details');
  });

  it('a support / guide goal shows its goal note in place of One hit, and still gets the More details button when advanced is off', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('mika', { advanced: false });
    await run();
    expect(screen.getByTestId('details-basis-note')).toBeInTheDocument();
    expect(screen.queryByTestId('details-hits')).toBeNull();
    expect(screen.getByTestId('details-more')).toBeInTheDocument();
    expect(screen.queryByTestId('details-worth')).toBeNull();
  });
});

describe('Roll table wording (5.0.138)', () => {
  it('has a row only for a stat with a positive change and one muted line per reason for the rest; the header names the change', async () => {
    await run();
    const t = screen.getByTestId('roll-worth');
    expect(t.querySelector('thead')).toHaveTextContent('Damage change');
    const rows = [...t.querySelectorAll('tbody tr')];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      // 5.0.139: the change is the 4th cell (stat, one roll, bar, change).
      const change = num(r.querySelectorAll('td')[3].textContent);
      expect(change).toBeGreaterThan(0);
      expect(r.className).not.toContain('muted');
    }
    // Every other substat is in exactly one reason line; the order of the lines is fixed.
    const rowStats = rows.map((r) => r.getAttribute('data-testid')!.replace('roll-worth-', ''));
    const lines = ['notWeighted', 'cap', 'alwaysCrit'].map((r) => screen.queryByTestId(`roll-worth-zero-${r}`)).filter((x): x is HTMLElement => !!x);
    const listed = lines.flatMap((l) => (l.textContent ?? '').replace(/^[^:]*: /, '').replace(/\.$/, '').split(', '));
    expect(rowStats.length + listed.length).toBe(gd.substatPool.length);
    expect(new Set(listed).size).toBe(listed.length);
    // A damage dealer's Defense and Health rolls add nothing to damage: they are in the "not counted" line.
    expect(screen.getByTestId('roll-worth-zero-notWeighted')).toHaveTextContent(/^Not counted by this goal: .*DEF.*HP/);
    // The table is as wide as its content (a CSS rule, not a stretched width inline).
    expect(t.className).toContain('roll-worth-table');
    expect((t as HTMLElement).style.width).toBe('');
  });

  it('a guide goal says "Score change"; value goals name their value', async () => {
    cleanup();
    vi.restoreAllMocks();
    // Mika (a support with a shield / heal kit) opens on the Shield / Heal goal now (game round, 2026-12-05); the weighted goal on a stat order is set explicitly here.
    await setup('mika');
    await run();
    expect(screen.getByTestId('roll-worth').querySelector('thead')).toHaveTextContent('Shield / Heal change');
    cleanup();
    vi.restoreAllMocks();
    await setup('mika', { goal: 'guide' });
    await run();
    expect(screen.getByTestId('roll-worth').querySelector('thead')).toHaveTextContent('Score change');
    cleanup();
    const row = (stat: string, delta: number): RollWorth => ({ stat, roll: 1, delta, deltaPct: delta, base: 10 }) as never;
    render(<RollWorthTable rows={[row('atkPct', 1)]} changeLabel="Shield / Heal change" />);
    expect(screen.getByTestId('roll-worth').querySelector('thead')).toHaveTextContent('Shield / Heal change');
  });

  it('zero reasons are grouped by reason, in plain words', () => {
    const row = (stat: string, delta: number, zeroReason?: RollWorth['zeroReason']): RollWorth => ({ stat, roll: 1, delta, deltaPct: delta, base: 10, zeroReason }) as never;
    const id = (label: string) => gd.substatPool.find((s) => gd.statById[s].label === label)!;
    render(<RollWorthTable rows={[row(id('ATK%'), 2), row(id('DEF'), 0, 'notWeighted'), row(id('HP'), 0, 'notWeighted'), row('critRate', 0, 'cap')]} />);
    expect(screen.getByTestId('roll-worth-zero-notWeighted')).toHaveTextContent('Not counted by this goal: DEF, HP.');
    expect(screen.getByTestId('roll-worth-zero-cap')).toHaveTextContent('At the cap: Crit Chance.');
    expect(screen.queryByTestId('roll-worth-zero-alwaysCrit')).toBeNull();
    expect(screen.queryByTestId(`roll-worth-${id('DEF')}`)).toBeNull();
    expect(screen.getByTestId(`roll-worth-${id('ATK%')}`)).toBeInTheDocument();
  });
});

describe('Best next roll (replaces the crit balance)', () => {
  it('the roll table ends with the best next roll, from the same rows as the table', async () => {
    await run();
    expect(screen.queryByTestId('details-crit')).toBeNull();
    const { best: expected } = detailsExpected('renoa');
    expect(expected).not.toBeNull();
    const label = (s: string) => (gd.statById as Record<string, { label: string } | undefined>)[s]?.label ?? s;
    expect(screen.getByTestId('roll-worth-crit').textContent).toBe(bestNextRollText(expected!, label));
    expect(screen.getByTestId('roll-worth-crit').textContent).toMatch(/^Best next roll: .+ damage$/);
    // the leader is the first row of the table
    const table = screen.getByTestId('roll-worth');
    const first = table.querySelector('tbody tr')!.getAttribute('data-testid')!.replace('roll-worth-', '');
    expect(expected!.stats.map((r) => r.stat)).toContain(first);
  });

  it('is hidden for the Damage goal (every hit crits) and for a guide goal; the Build CV column goes with it', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('renoa', { goal: 'damage' });
    await run();
    expect(screen.getByTestId('build-details')).toBeInTheDocument();
    expect(screen.queryByTestId('details-crit')).toBeNull();
    expect(screen.queryByTestId('result-col-cv')).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    await setup('mika');
    await run();
    expect(screen.queryByTestId('details-crit')).toBeNull();
    expect(screen.queryByTestId('result-col-cv')).toBeNull();
  });
});

describe('Results grid (5.0.138)', () => {
  it('# and the compare tick are sticky on the left, the tick right after #', async () => {
    await run();
    for (const key of ['rank', 'tick']) expect(screen.getByTestId(`result-col-${key}`).className).toContain('rg-sticky');
    expect(screen.getByTestId('result-col-tick').style.left).toBe('38px');
    const tick = screen.getByTestId('opt-compare-tick-0').closest('[role="gridcell"]')!;
    expect(tick.className).toContain('rg-sticky');
    expect((tick as HTMLElement).style.left).toBe('38px');
    expect(within(rowsOf(screen.getByTestId('opt-results-grid'))[0]).getAllByRole('gridcell')[0].className).toContain('rg-sticky');
    expect(screen.getByTestId('result-col-score').className).not.toContain('rg-sticky');
  });

  it('the Build CV column adds up the crit value of the six pieces, and sorts', async () => {
    const grid = await run();
    const head = screen.getByTestId('result-col-cv');
    expect(head).toHaveTextContent('Crit value');
    expect(head.title).toContain("Measures Crit Chance and Crit DMG from the six fragments' substats only (2 × Crit Chance + Crit DMG, so Crit Chance counts double). It ignores the character. The Optimizer ranks results by Score.");
    const inv = useApp.getState().account.inventory;
    const stored = useResults.getState().byCharacter.renoa!.report.results;
    const cols = [...screen.getByTestId('opt-results-grid').querySelectorAll('[role="columnheader"]')].map((h) => h.getAttribute('data-testid'));
    const at = cols.indexOf('result-col-cv');
    expect(at).toBeGreaterThan(0);
    rowsOf(grid).forEach((r, i) => {
      const sum = Object.values(stored[i].itemIds).reduce((n, id) => n + critValue(inv.find((f) => f.id === id)!).cv, 0);
      expect(num(within(r).getAllByRole('gridcell')[at].textContent)).toBeCloseTo(sum, 1);
    });
    fireEvent.click(head);
    const vals = rowsOf(grid).map((r) => num(within(r).getAllByRole('gridcell')[at].textContent));
    expect(vals).toEqual([...vals].sort((a, b) => b - a));
    expect(new Set(vals).size).toBeGreaterThan(1);
  });
});
