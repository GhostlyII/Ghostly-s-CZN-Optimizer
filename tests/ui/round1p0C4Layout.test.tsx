// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';

// Round 1.0 C4: Relics & team layout (N1) and the "Differ by" help (N2).
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();
const scroll = vi.fn();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  scroll.mockClear();
  Element.prototype.scrollIntoView = scroll;
  for (const k of ['czno.optimizerRecent', 'czno.optimizerTeam', 'czno.charactersView']) localStorage.removeItem(k);
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'rossweisse', toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    useApp.getState().updateCharacter('rossweisse', { owned: true });
    useApp.getState().addFragments(generateFragments(gd, { count: 60, seed: 21, levels: 'max' }));
    useApp.getState().setOptimizerConfig('rossweisse', { ...defaultOptimizerConfig(gd, 'rossweisse', gd.profilesByCharacter.rossweisse[0]), setRequirement: { mode: 'any' } as never });
  });
});
afterEach(() => cleanup());

describe('Optimizer page (round 1.0 C4)', () => {
  it('Relics & team: both relic cards in one pair container, Team buffs after it, the row still folds', async () => {
    render(<OptimizerPage />);
    const row = await screen.findByTestId('fold-opt.relics');
    const pair = within(row).getByTestId('opt-relics-pair');
    expect(within(pair).getByTestId('savedata-card')).toBeTruthy();
    expect(within(pair).getByTestId('opt-suggested-relics')).toBeTruthy();
    expect(pair.nextElementSibling?.textContent).toMatch(/^Team buffs/);
    expect(pair.nextElementSibling!.compareDocumentPosition(pair) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    const panels = row.querySelector('.fold-panels') as HTMLElement;
    expect(panels.hidden).toBe(false);
    fireEvent.click(screen.getByTestId('fold-opt.relics-toggle'));
    expect(panels.hidden).toBe(true);
    expect(row.className).toMatch(/folded/);
  });

  it('"Differ by" help explains slots, empty slots and Off', async () => {
    render(<OptimizerPage />);
    const label = (await screen.findAllByText(/Differ by/))[0];
    const row = label.closest('.row')!;
    fireEvent.focus(row.querySelector('.tip') as HTMLElement);
    const tip = (await screen.findByRole('tooltip')).textContent ?? '';
    expect(tip).toBe('Each result uses at least this many different slots than every higher result in the list, so you see real alternatives. A slot that is empty in one result and filled in the other counts as different. Off skips this comparison.');
  });
});
