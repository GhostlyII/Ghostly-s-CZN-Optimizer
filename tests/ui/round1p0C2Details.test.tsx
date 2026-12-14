// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { BuildDetails, resetDetailsMore } from '@/ui/components/BuildDetails';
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
import { SLOT_IDS } from '@/domain/types';

// Round 1.0 lane C2: set effects under the damage split, Fragment Scores help, "What this build needs next".
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

async function setup(characterId: string) {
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
    st.setOptimizerConfig(characterId, { ...base, constraints: [], setRequirement: { mode: 'any' }, topN: 8, timeLimitSec: 30 });
    st.updateSettings({ showAdvancedDetails: true });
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
}

/** Details of the best build worn (the "your current build" case); goals are added after the search so they cannot change it. */
async function renderCurrent(cid: string, goals: { stat: string; min: number; optional?: boolean }[] = []) {
  await run();
  const stored = useResults.getState().byCharacter[cid]!.report.results[0];
  cleanup();
  act(() => {
    for (const s of SLOT_IDS) if (stored.itemIds[s]) useApp.getState().equip(cid, stored.itemIds[s]!);
    if (goals.length) {
      const base = defaultOptimizerConfig(gd, cid, gd.profilesByCharacter[cid][0]);
      useApp.getState().setOptimizerConfig(cid, { ...base, topN: 8, constraints: goals.map((g) => ({ stat: g.stat, min: g.min, enabled: true, optional: !!g.optional })) as never });
    }
  });
  const row = { index: 0, rank: 1, itemIds: stored.itemIds, sets: [], score: 1, delta: 0, deltaPct: 0, same: true, stats: {}, avgHit: 1, critHit: 1, buildCv: null, goalsMet: 0, goalsTotal: 0, takes: 0, missing: false } as never;
  render(<BuildDetails row={row} characterId={cid} />);
}

describe('What this build needs next (damage character)', () => {
  it('shows unmet goals, a numbered sub-stat list with gains in damage, the guide main stats and the footer; the Next crit roll tile is gone', async () => {
    await renderCurrent('renoa', [{ stat: 'atk', min: 99999 }, { stat: 'hp', min: 9999999, optional: true }]);
    const card = screen.getByTestId('details-needs');
    expect(within(card).getByRole('heading', { name: 'What this build needs next' })).toBeInTheDocument();
    const goals = within(card).getByTestId('needs-goals');
    expect(within(goals).getAllByTestId('needs-goal-required')[0].textContent).toContain('needed for A');
    expect(within(goals).getAllByTestId('needs-goal-optional')[0].textContent).toContain('needed for S');
    const items = within(within(card).getByTestId('needs-ranked')).getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(1);
    expect(items[0].textContent).toMatch(/^1\./);
    expect(items[0].textContent).toMatch(/\+\d+\.\d\d% damage/);
    expect(within(card).getByTestId('needs-footer').textContent).toBe('Based on one average roll of each stat on this build; not a guaranteed best upgrade.');
    const mains = within(card).getByTestId('needs-mains');
    expect(mains.textContent).toContain('Guide recommendation');
    expect(within(mains).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('details-crit')).toBeNull();
    expect(screen.getByTestId('details-worth')).toBeInTheDocument(); // the roll table stays
  });

  it('says "All goals met" when nothing is missed', async () => {
    await renderCurrent('renoa', [{ stat: 'atk', min: 1 }]);
    expect(screen.getByTestId('needs-goals-met')).toHaveTextContent('All goals met');
    expect(screen.queryByTestId('needs-goal-required')).toBeNull();
  });
});

describe('What this build needs next (support goal)', () => {
  it('uses no damage wording for a guide-weighted goal', async () => {
    cleanup();
    vi.restoreAllMocks();
    await setup('mika');
    await renderCurrent('mika');
    const card = screen.getByTestId('details-needs');
    expect(card.textContent!.toLowerCase()).not.toContain('damage');
    expect(within(card).getByTestId('needs-subs')).toBeInTheDocument();
  });
});

describe('Details layout and Fragment Scores help', () => {
  it('Set effects sit directly under "Where the damage comes from" and no longer in the full table', async () => {
    await renderCurrent('renoa');
    const parts = screen.getByTestId('details-parts');
    const sets = screen.getByTestId('details-sets');
    expect(parts.nextElementSibling).toBe(sets);
    expect(within(screen.getByTestId('result-details')).queryByText('Set effects')).toBeNull();
  });

  it('a DoT child row reads "of which ..." and its percent is a share of the DoT', async () => {
    await renderCurrent('renoa');
    document.querySelectorAll('.bd-part-sub').forEach((k) => {
      expect(k.querySelector('.bd-part-label')!.textContent).toMatch(/^of which /);
      expect(parseInt(k.querySelector('.bd-part-pct')!.textContent!, 10)).toBeLessThanOrEqual(100);
    });
  });

  it('every Fragment Score has a keyboard-reachable help that says what removing the piece does', async () => {
    await renderCurrent('renoa');
    for (const s of SLOT_IDS) {
      const tip = screen.getByTestId(`fragment-score-help-${s}`).querySelector('.tip') as HTMLElement;
      expect(tip.tabIndex).toBe(0);
      fireEvent.focus(tip);
      const body = screen.getAllByRole('tooltip').map((t) => t.textContent ?? '').join('|');
      expect(body).toMatch(/Without this piece the build scores .+ lower \(its set bonus included\)\.|does not lower the build score/);
      fireEvent.blur(tip);
    }
  });
});
