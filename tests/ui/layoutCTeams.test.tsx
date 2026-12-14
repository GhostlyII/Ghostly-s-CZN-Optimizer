// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { bossEntries } from '@/domain/teams/bosses';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { stripEdges, stripScrollTarget } from '@/ui/components/BossStrip';
import { TeamsPage } from '@/ui/pages/TeamsPage';
import { pickSearch, searchOptionValues } from '../helpers/searchSelect';

const gd = bundledGameData();
const entries = bossEntries();
const herald = entries.find((e) => e.name === 'Herald of Judgment')!;
const other = entries.find((e) => e.mode === 'chaos' && e.id !== herald.id)!;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  localStorage.clear();
  const account = emptyAccount();
  for (const c of gd.characters) account.characters[c.id] = { ...(account.characters[c.id] ?? {}), owned: true } as never;
  act(() => useApp.setState({ gd, account }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  act(() => useUi.setState({ teamsFocus: null }));
});

const before = (a: HTMLElement, b: HTMLElement) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Teams layout, lane C (2026-12-03)', () => {
  it('uses the normal page width and has no side column', () => {
    const { container } = render(<TeamsPage />);
    const page = screen.getByTestId('page-teams');
    expect(page).toHaveClass('page');
    expect(page).not.toHaveClass('page-wide');
    expect(container.querySelector('.teams-side')).toBeNull();
    expect(screen.queryByTestId('teams-side')).toBeNull();
  });

  it('Chaos: filters on top in two stacks, results and roster below', () => {
    render(<TeamsPage />);
    const top = screen.getByTestId('teams-filters');
    const left = screen.getByTestId('teams-filters-left');
    const right = screen.getByTestId('teams-filters-right');
    // Find best teams for sits under Boss so the two columns are about the same height.
    expect([...left.children].map((c) => c.getAttribute('data-testid'))).toEqual(['boss-card', 'teams-for']);
    const kids = [...right.children].map((c) => c.getAttribute('data-testid'));
    expect(kids).toEqual(['weakness-card', 'options-card', 'include-card']);
    const options = screen.getByTestId('options-card');
    for (const id of ['no-shared', 'team-count', 'find-teams']) expect(within(options).getByTestId(id)).toBeInTheDocument();
    const main = screen.getByTestId('teams-main');
    expect(within(main).getByTestId('teams-results')).toBeInTheDocument();
    expect(within(main).getByTestId('roster')).toBeInTheDocument();
    expect(within(top).queryByTestId('teams-results')).toBeNull();
    expect(before(top, main)).toBe(true);
  });

  it('the dropdown, the strip, the chips and Clear stay in sync', async () => {
    render(<TeamsPage />);
    const select = screen.getByTestId('boss-select');
    await pickSearch(select, herald.id);
    expect(screen.getByTestId(`boss-${herald.id}`)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId(`boss-${herald.id}`)).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('boss-panel')).toHaveTextContent('Herald of Judgment');
    expect(screen.getByTestId('weak-justice')).toHaveClass('on');
    await userEvent.click(screen.getByTestId(`boss-${other.id}`));
    expect(screen.getByTestId('boss-select')).toHaveAttribute('data-value', other.id);
    await userEvent.click(screen.getByTestId('boss-clear'));
    expect(screen.getByTestId('boss-select')).toHaveAttribute('data-value', '');
    expect(screen.queryByTestId('boss-panel')).toBeNull();
    await pickSearch(screen.getByTestId('boss-select'), herald.id);
    await userEvent.click(screen.getByTestId('weak-passion'));
    expect(screen.getByTestId('boss-select')).toHaveAttribute('data-value', '');
  });

  it('the mode filter narrows the strip and the dropdown alike; the picked boss stays in the dropdown', async () => {
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId('boss-mode-rift'));
    const stripIds = within(screen.getByTestId('boss-strip-list')).getAllByRole('listitem').map((e) => e.getAttribute('data-testid')!.replace(/^boss-/, ''));
    expect(stripIds.length).toBeGreaterThan(0);
    expect(await searchOptionValues(screen.getByTestId('boss-select'))).toEqual(stripIds);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByTestId('boss-mode-all'));
    await userEvent.click(screen.getByTestId(`boss-${other.id}`));
    await userEvent.click(screen.getByTestId('boss-mode-rift'));
    expect(await searchOptionValues(screen.getByTestId('boss-select'))).toEqual([other.id, ...stripIds]);
    expect(within(screen.getByTestId('boss-strip-list')).queryByRole('listitem', { current: true })).toBeNull();
    expect(screen.getByTestId('boss-strip-list').querySelector('[aria-current="true"]')).toBeNull();
  });

  it('arrows follow the scroll position', () => {
    render(<TeamsPage />);
    const left = screen.getByTestId('boss-strip-left');
    const right = screen.getByTestId('boss-strip-right');
    expect(left).toBeDisabled();
    expect(right).toBeDisabled();
    const list = screen.getByTestId('boss-strip-list');
    let sl = 0;
    Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 1000 });
    Object.defineProperty(list, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(list, 'scrollLeft', { configurable: true, get: () => sl, set: (v: number) => { sl = v; } });
    fireEvent.scroll(list);
    expect(right).toBeEnabled();
    expect(left).toBeDisabled();
    sl = 700;
    fireEvent.scroll(list);
    expect(right).toBeDisabled();
    expect(left).toBeEnabled();
  });

  it('Left, Right, Home and End move focus between boss cards', async () => {
    render(<TeamsPage />);
    const cards = within(screen.getByTestId('boss-strip-list')).getAllByRole('listitem');
    act(() => cards[0].focus());
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cards[1]);
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(cards[cards.length - 1]);
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(cards[0]);
  });

  it('strip helpers', () => {
    expect(stripEdges(0, 300, 1000)).toEqual({ left: false, right: true });
    expect(stripEdges(700, 300, 1000)).toEqual({ left: true, right: false });
    expect(stripScrollTarget({ left: 900, width: 232 }, { scrollLeft: 0, width: 400 })).toBe(816);
    expect(stripScrollTarget({ left: 50, width: 232 }, { scrollLeft: 0, width: 400 })).toBeNull();
    expect(stripScrollTarget({ left: 900, width: 232 }, { scrollLeft: 0, width: 0 })).toBeNull();
  });

  it('Open in Teams: no boss, the character lit, the note points up', () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    const id = gd.characters[0].id;
    act(() => useUi.setState({ teamsFocus: id }));
    render(<TeamsPage />);
    expect(screen.getByTestId('page-teams')).toBeInTheDocument();
    expect(screen.getByTestId('teams-for-reset-note')).toHaveTextContent('above');
    expect(screen.getByTestId(`roster-${id}`)).toHaveClass('roster-focus');
    expect(screen.getByTestId('boss-select')).toHaveAttribute('data-value', '');
  });

  it('FSO planner: boss column and controls on top, slots and roster below', async () => {
    render(<TeamsPage />);
    await userEvent.click(within(screen.getByTestId('teams-mode')).getByText('Full-Scale Offensive'));
    expect(localStorage.getItem('czno.teamsMode')).toBe('fso');
    const top = screen.getByTestId('plan-top');
    const bossCol = within(top).getByTestId('plan-boss-col');
    for (const id of ['plan-fso-group', 'plan-fso-note-body']) expect(within(bossCol).getByTestId(id)).toBeInTheDocument();
    const controls = within(top).getByTestId('plan-controls');
    for (const id of ['plan-counter', 'plan-suggest', 'plan-clear', 'plan-include-card']) expect(within(controls).getByTestId(id)).toBeInTheDocument();
    const main = screen.getByTestId('plan-main');
    expect(within(main).getByTestId('plan-slot-0-0')).toBeInTheDocument();
    expect(within(main).getByTestId('plan-roster')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-side')).toBeNull();
  });

  it('Rift planner: tips fold, game teams sit above the roster, Fill still works', async () => {
    localStorage.setItem('czno.teamsMode', 'rift');
    render(<TeamsPage />);
    const body = screen.getByTestId('rift-tips-body');
    expect(body).toHaveClass('folded');
    expect(body.textContent).toContain('3 Safeguard');
    await userEvent.click(screen.getByTestId('rift-tips-toggle'));
    expect(screen.getByTestId('rift-tips-body')).not.toHaveClass('folded');
    expect(screen.getByTestId('rift-tips-toggle')).toHaveAttribute('aria-expanded', 'true');
    const main = screen.getByTestId('plan-main');
    const game = screen.queryByTestId('plan-game-teams');
    if (game) {
      expect(main).toContainElement(game);
      expect(before(game, screen.getByTestId('plan-roster'))).toBe(true);
    }
    await userEvent.click(screen.getByTestId('plan-suggest'));
    expect(Number(screen.getByTestId('plan-counter').textContent!.split('/')[0])).toBeGreaterThan(3);
  });
});
