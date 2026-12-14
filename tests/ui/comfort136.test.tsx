// @vitest-environment jsdom
// 5.0.136 comfy UI round 2: the More menu, page subtitles, result-card and export menus, Keep upgrading options, the relic strip.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { optimizerClient } from '@/domain/optimizer/client';
import type { SearchReport } from '@/domain/optimizer/types';
import { SLOT_IDS } from '@/domain/types';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useResults } from '@/state/results';
import { useUi } from '@/state/ui';
import { useUpgradeWatch } from '@/state/upgradeWatch';
import { MoreMenu } from '@/ui/components/common';
import { PageSubtitle } from '@/ui/components/PageSubtitle';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { AssessmentPage } from '@/ui/pages/AssessmentPage';
import { ImportPage } from '@/ui/pages/ImportPage';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});
beforeEach(async () => {
  localStorage.clear();
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('MoreMenu', () => {
  it('opens on click and closes after an item is clicked', async () => {
    const pick = vi.fn();
    render(
      <MoreMenu testId="m">
        <button className="menu-item" onClick={pick} data-testid="item">
          <b>Do it</b>
        </button>
      </MoreMenu>,
    );
    expect(screen.queryByTestId('item')).toBeNull();
    await userEvent.click(screen.getByTestId('m'));
    await userEvent.click(screen.getByTestId('item'));
    expect(pick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('item')).toBeNull();
  });

  it('is reachable by keyboard: first item focused on open, arrows move, Esc returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(
      <MoreMenu testId="m">
        <button className="menu-item" data-testid="a"><b>A</b></button>
        <button className="menu-item" disabled data-testid="off"><b>Off</b></button>
        <button className="menu-item" data-testid="b"><b>B</b></button>
      </MoreMenu>,
    );
    const trigger = screen.getByTestId('m');
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByTestId('a')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByTestId('b')).toHaveFocus(); // the disabled row is skipped
    await user.keyboard('{ArrowUp}');
    expect(screen.getByTestId('a')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('a')).toBeNull();
    expect(trigger).toHaveFocus();
  });
});

describe('PageSubtitle', () => {
  it('is short with an info tip when advanced details are off, and full when they are on', () => {
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: false }));
    const { container } = render(<PageSubtitle short="Short line." more="The longer explanation." testId="sub" />);
    expect(screen.getByTestId('sub')).toHaveTextContent('Short line.');
    expect(screen.getByTestId('sub')).not.toHaveTextContent('The longer explanation.');
    expect(container.querySelector('.tip')).not.toBeNull();
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: true }));
    expect(screen.getByTestId('sub')).toHaveTextContent('Short line. The longer explanation.');
    expect(container.querySelector('.tip')).toBeNull();
  });
});

describe('Optimizer result card', () => {
  it('keeps Equip buttons in the row and reaches Save, Compare and Copy through More', async () => {
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 120, seed: 7, levels: 'max' }).map((f, i) => ({ ...f, id: `frag-${i}`, gameUid: `UID-${i}` })));
      for (const c of ['renoa', 'rin', 'haru']) st.updateCharacter(c, { owned: true });
      st.setOptimizerConfig('renoa', { ...defaultOptimizerConfig(gd, 'renoa', null), constraints: [], setRequirement: { mode: 'any' }, timeLimitSec: 30 });
      useUi.setState({ page: 'optimizer', characterId: 'renoa' });
    });
    const inv = useApp.getState().account.inventory;
    const itemIds = Object.fromEntries(SLOT_IDS.map((s) => [s, inv.filter((f) => f.slot === s && !f.equippedBy)[0]?.id]).filter(([, id]) => id));
    const report: SearchReport = {
      requestId: 'fake', status: 'complete', proven: true,
      results: [{ itemIds, score: 150, finals: {} as never, sets: [], constraints: { ok: true, shortfall: 0, details: [] }, conditional: {} as never }],
      nodes: 1, leaves: 1, prunedByBound: 0, prunedByFeasibility: 0, elapsedMs: 5, candidates: {} as never, combinations: 1, notes: [],
    };
    vi.spyOn(optimizerClient(), 'runParallel').mockImplementation(() => ({ promise: Promise.resolve(report), cancel() {} }));
    render(<OptimizerPage />);
    fireEvent.click(await screen.findByTestId('opt-run'));
    const card = (await screen.findAllByTestId('result-card'))[0];
    expect(within(card).getByTestId('result-equip')).toBeInTheDocument();
    expect(within(card).getByTestId('result-guided')).toBeInTheDocument();
    expect(within(card).queryByTestId('result-save')).toBeNull();
    fireEvent.click(within(card).getByTestId('result-more'));
    expect(screen.getByTestId('result-save')).toBeInTheDocument();
    expect(screen.getByTestId('result-compare')).toBeInTheDocument();
    expect(screen.getByTestId('result-copy-text')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('result-save'));
    expect(screen.queryByTestId('result-compare')).toBeNull(); // the menu closed
  });
});

describe('Import / Export', () => {
  it('keeps the full backup visible and reaches Export for a friend through Other exports', async () => {
    render(<ImportPage />);
    expect(screen.getByTestId('export-backup')).toBeInTheDocument();
    expect(screen.getByTestId('export-copy-backup')).toBeInTheDocument();
    expect(screen.queryByTestId('export-share')).toBeNull();
    await userEvent.click(screen.getByTestId('export-more'));
    expect(screen.getByTestId('export-share')).toBeInTheDocument();
    expect(screen.getByTestId('export-copy-inventory')).toBeInTheDocument();
  });
});

describe('Keep upgrading? panel', () => {
  it('folds its options while idle and opens them while it runs', () => {
    act(() => useUpgradeWatch.setState({ status: 'idle' }));
    render(<AssessmentPage />);
    const options = screen.getByTestId('assess-watch-options') as HTMLDetailsElement;
    expect(options.open).toBe(false);
    expect(screen.getByTestId('assess-watch-start')).toBeInTheDocument();
    act(() => useUpgradeWatch.setState({ status: 'running' }));
    expect((screen.getByTestId('assess-watch-options') as HTMLDetailsElement).open).toBe(true);
    act(() => useUpgradeWatch.setState({ status: 'idle' }));
  });
});

describe('Suggested relics panel', () => {
  it('is always a card: no Suggestions only fold, a "Not part of your build" tag and a How these are picked pop-up; a slot disclosure opens and closes', async () => {
    render(<SuggestedRelicsPanel characterId="rossweisse" />);
    const panel = screen.getByTestId('relic-advisor');
    expect(panel).toHaveClass('card');
    expect(panel).toHaveTextContent(/Suggested relics.*for Rossweisse/);
    expect(screen.queryByTestId('relic-advisor-toggle')).toBeNull();
    expect(screen.queryByRole('button', { name: /Suggestions only/ })).toBeNull();
    expect(panel).toHaveTextContent('Not part of your build');
    const how = screen.getByTestId('relic-advisor-how');
    expect(how).toHaveTextContent('How these are picked');
    expect(screen.queryByTestId('relic-advisor-why')).toBeNull();
    await userEvent.click(how);
    expect(screen.getByTestId('relic-advisor-why')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('relic-advisor-why')).toBeNull());
    // the per-slot disclosure
    const slot = (['weapon', 'armor', 'accessory'] as const).find((s) => screen.queryByTestId(`advisor-slot-choices-${s}`));
    expect(slot).toBeTruthy();
    const choices = screen.getByTestId(`advisor-slot-choices-${slot}`) as HTMLDetailsElement;
    expect(choices.open).toBe(false);
    await userEvent.click(within(choices).getByText('Choices and conditions'));
    expect(choices.open).toBe(true);
    expect(within(choices).getByTestId(`advisor-slot-why-${slot}`)).toBeVisible();
    await userEvent.click(within(choices).getByText('Choices and conditions'));
    expect(choices.open).toBe(false);
  });
});
