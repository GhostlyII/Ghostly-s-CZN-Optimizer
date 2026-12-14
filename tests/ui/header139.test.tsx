// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CharacterPage } from '@/ui/pages/CharacterPage';
import { RollWorthTable } from '@/ui/components/RollWorthTable';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import type { RollWorth } from '@/domain/calc/scoreExplain';

// 5.0.139: character page header order (Back, previous, portrait, next, name) and the roll table's "why" tip.
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

beforeEach(async () => {
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'character', characterId: 'olga', characterBrowseOrder: ['olga', 'renoa', 'haru'], toasts: [], confirmReq: null }, true);
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

describe('character page header (5.0.139)', () => {
  it('reads Back, previous, portrait, next, then the name; Back says where it goes', () => {
    render(<CharacterPage />);
    const back = screen.getByTestId('char-back');
    const prev = screen.getByTestId('char-previous');
    const next = screen.getByTestId('char-next');
    const name = screen.getByRole('heading', { level: 1 });
    const portrait = document.querySelector('.character-navigation .portrait-picker, .character-navigation .avatar, .character-navigation img') ?? prev.nextElementSibling!;
    expect(back).toHaveTextContent('Characters');
    expect(back).toHaveAttribute('aria-label', 'Characters');
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(back, prev)).toBe(true);
    expect(follows(prev, portrait)).toBe(true);
    expect(follows(portrait, next)).toBe(true);
    expect(follows(next, name)).toBe(true);
    // previous and next flank the portrait inside one group
    expect(prev.parentElement).toBe(next.parentElement);
    expect(prev.parentElement).toHaveAttribute('role', 'group');
    expect(prev.parentElement).toHaveAttribute('aria-label', 'Browse characters');
    expect(prev.nextElementSibling).toBe(next.previousElementSibling);
  });

  it('Back returns to the Characters list; the arrows still move through the browse order', async () => {
    const user = userEvent.setup();
    useUi.setState({ characterId: 'renoa' });
    render(<CharacterPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Renoa');
    await user.click(screen.getByTestId('char-next'));
    expect(useUi.getState().characterId).toBe('haru');
    await user.click(screen.getByTestId('char-previous'));
    expect(useUi.getState().characterId).toBe('renoa');
    await user.click(screen.getByTestId('char-back'));
    expect(useUi.getState().page).toBe('characters');
  });
});

describe('roll table "why" tip (5.0.139)', () => {
  const row = (stat: string, why: string): RollWorth => ({ stat, roll: 6.5, delta: 2, deltaPct: 2, base: 10, why }) as never;
  const atk = gd.substatPool.find((s) => gd.statById[s].label === 'ATK')!;

  it('opens when the stat tip gets keyboard focus and closes on Esc', () => {
    render(<RollWorthTable rows={[row(atk, 'Why text here.')]} />);
    expect(screen.queryByRole('tooltip')).toBeNull();
    const tip = screen.getByTestId(`roll-worth-${atk}`).querySelector<HTMLElement>('.tip')!;
    expect(tip.tabIndex).toBe(0);
    act(() => tip.focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent('Why text here.');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('with Show advanced details on the why also shows as a muted line under the stat name', () => {
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: true }));
    render(<RollWorthTable rows={[row(atk, 'Why text here.')]} />);
    expect(screen.getByTestId(`roll-worth-why-${atk}`)).toHaveTextContent('Why text here.');
    cleanup();
    act(() => useApp.getState().updateSettings({ showAdvancedDetails: false }));
    render(<RollWorthTable rows={[row(atk, 'Why text here.')]} />);
    expect(screen.queryByTestId(`roll-worth-why-${atk}`)).toBeNull();
  });
});
