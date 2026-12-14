// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { CharacterPage } from '@/ui/pages/CharacterPage';
import { SLOT_IDS } from '@/domain/types';
import { resetDetailsMore } from '@/ui/components/BuildDetails';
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

// Round 1.0 follow-up (B1): Details of another build with a damage split stack Now, split, set effects on the left, the roll table alone on the right.
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetDetailsMore();
});

async function run(characterId: string) {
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
  render(<OptimizerPage />);
  fireEvent.click(await screen.findByTestId('opt-run'));
  await screen.findByTestId('opt-results-grid');
}

describe('Details gap (B1)', () => {
  it('another build with a damage split: Now, damage split and set effects on the left, the roll table alone on the right, one-column order Now, split, sets, roll worth', async () => {
    await run('renoa');
    const left = screen.getByTestId('details-left');
    const right = screen.getByTestId('details-right');
    for (const id of ['result-diff', 'details-parts', 'details-sets']) expect(within(left).getByTestId(id)).toBeInTheDocument();
    expect(right.children).toHaveLength(1);
    expect(within(right).getByTestId('details-worth')).toBeInTheDocument();
    const order = ['result-diff', 'details-parts', 'details-sets', 'details-worth'].map((id) => screen.getByTestId(id));
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a support goal (no damage split) is unchanged: Now on the left, roll table then set effects on the right', async () => {
    await run('mika');
    expect(screen.queryByTestId('details-parts')).toBeNull();
    expect(within(screen.getByTestId('details-left')).getByTestId('result-diff')).toBeInTheDocument();
    const right = screen.getByTestId('details-right');
    expect([...right.children].map((c) => c.getAttribute('data-testid'))).toEqual(['details-worth', 'details-sets']);
  });
});

describe('What this build needs next on the Character page (B3)', () => {
  const setup = () => {
    useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    useUi.setState({ ...initialUi, page: 'character', characterId: 'renoa', toasts: [], confirmReq: null }, true);
    return useApp.getState().init(new MemoryStorageAdapter());
  };

  it('is hidden while nothing is worn', async () => {
    await setup();
    act(() => useApp.getState().updateCharacter('renoa', { owned: true }));
    render(<CharacterPage />);
    expect(screen.queryByTestId('character-needs-next')).toBeNull();
  });

  it('shows with the lead line once a piece is worn, using the same roll rows as How this is scored', async () => {
    await setup();
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 120, seed: 7, levels: 'max' }).map((f, i) => ({ ...f, id: `frag-${i}` })));
      st.updateCharacter('renoa', { owned: true });
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) st.equip('renoa', f.id);
      }
    });
    render(<CharacterPage />);
    const box = screen.getByTestId('character-needs-next');
    expect(box).toHaveTextContent('For the pieces worn now');
    expect(within(box).getByTestId('details-needs')).toBeInTheDocument();
    expect(within(box).getByText('What this build needs next')).toBeInTheDocument();
    expect(screen.getByTestId('score-why')).toBeInTheDocument();
  });
});
