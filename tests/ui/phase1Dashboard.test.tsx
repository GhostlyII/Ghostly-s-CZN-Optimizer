// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assessInventory, verdictCounts } from '@/domain/calc/assessment';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { resetRankBaseline } from '@/ui/pagePrefs';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useUpgradeWatch } from '@/state/upgradeWatch';
import { DashboardPage } from '@/ui/pages/DashboardPage';

const gd = bundledGameData();
const record = (id: string, at: string, added: number) => ({ id, at, fileName: `${id}.json`, format: 'simple-json', added, updated: 1, skipped: 0, errors: 0 });

function setup(opts: { gear?: string[]; history?: ReturnType<typeof record>[] } = {}) {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 120, seed: 7, levels: 'max' });
  account.importHistory = opts.history ?? [];
  act(() => useApp.setState({ gd, account }));
  act(() => {
    for (const cid of opts.gear ?? ['renoa', 'rin', 'olga']) {
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) useApp.getState().equip(cid, f.id);
      }
    }
  });
}

beforeEach(() => {
  localStorage.clear();
  resetRankBaseline();
  act(() => useUi.setState({ page: 'dashboard' }));
  act(() => useUpgradeWatch.setState({ summary: null }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  resetRankBaseline();
});

describe('Dashboard: Best-built cards (DB1, DB8)', () => {
  it('shows a short next step on every card (DB1)', () => {
    setup();
    render(<DashboardPage />);
    const cards = screen.getAllByTestId('top-build');
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(within(card).getByTestId('top-build-next').textContent).toMatch(/^Next: .+/);
  });

  it('has no Most improvable switch and clears its saved choice; shows the Worth investing in card', () => {
    localStorage.setItem('czno.dashboardTopMode', '"improvable"');
    setup();
    render(<DashboardPage />);
    expect(screen.queryByTestId('top-mode')).toBeNull();
    expect(screen.getByTestId('top-builds')).not.toHaveTextContent('Most improvable');
    expect(localStorage.getItem('czno.dashboardTopMode')).toBeNull();
    expect(screen.getByTestId('worth-building')).toHaveTextContent('Worth investing in');
  });

  it('Worth building lists at most five rows, and Include unowned adds unowned characters', async () => {
    const user = userEvent.setup();
    setup();
    render(<DashboardPage />);
    const before = screen.queryAllByTestId('worth-row').length;
    await user.click(screen.getByTestId('worth-unowned'));
    const rows = screen.getAllByTestId('worth-row');
    expect(rows.length).toBeLessThanOrEqual(5);
    expect(rows.length).toBeGreaterThanOrEqual(before);
    expect(rows[0]).toHaveTextContent(/No \w+ DPS (at A yet|owned)|In \d+ recommended team/);
  });

  it('Worth building says "No <Attribute> DPS owned" and names who to pull once Include unowned is on', async () => {
    const user = userEvent.setup();
    setup();
    act(() => useApp.setState({ account: { ...useApp.getState().account, characters: {} } }));
    render(<DashboardPage />);
    const before = screen.getAllByTestId('worth-row').filter((r) => /DPS owned$/.test(r.querySelector('b')?.textContent ?? ''));
    expect(before.length).toBeGreaterThan(0);
    expect(before[0]).toHaveTextContent('Include unowned');
    await user.click(screen.getByTestId('worth-unowned'));
    const rows = screen.getAllByTestId('worth-row');
    expect(rows.length).toBeLessThanOrEqual(5);
    expect(rows[0]).not.toHaveTextContent('Include unowned');
    expect(rows[0]).toHaveTextContent(/DPS owned$/);
  });

  it('shows the build rank change since the last session, from the ranks saved by the previous run (DB8)', () => {
    setup();
    // the first run saves today's ranks and shows no change
    const { unmount } = render(<DashboardPage />);
    expect(screen.queryAllByTestId('top-build-delta')).toHaveLength(0);
    const saved = JSON.parse(localStorage.getItem('czno.dashboardRanks.default')!) as { ranks: Record<string, number> };
    expect(Object.keys(saved.ranks).length).toBeGreaterThan(0);
    unmount();
    // a later run whose saved ranks were lower shows the gain
    const lowered = Object.fromEntries(Object.entries(saved.ranks).map(([k, v]) => [k, v - 7]));
    localStorage.setItem('czno.dashboardRanks.default', JSON.stringify({ at: '2026-11-01T00:00:00Z', ranks: lowered }));
    resetRankBaseline();
    render(<DashboardPage />);
    const deltas = screen.getAllByTestId('top-build-delta');
    expect(deltas.length).toBeGreaterThan(0);
    for (const d of deltas) expect(d.textContent).toMatch(/^\+\d+$/);
  });
});

describe('Dashboard: tiles, characters, relics, activity (DB2, DB4, DB6, DB11)', () => {
  it('shows pieces added by the last import with a trend, and geared characters against the last session (DB2)', () => {
    setup({ history: [record('c', '2026-11-20T10:00:00Z', 12), record('b', '2026-11-10T10:00:00Z', 5), record('a', '2026-11-01T10:00:00Z', 90)] });
    localStorage.setItem('czno.dashboardRanks.default', JSON.stringify({ at: '2026-11-01T00:00:00Z', ranks: { renoa: 50 } }));
    resetRankBaseline();
    render(<DashboardPage />);
    const tiles = screen.getByTestId('dash-tiles');
    expect(within(tiles).getByTestId('dash-tile-change')).toHaveTextContent('+12 in the last import');
    expect(within(tiles).getByTestId('dash-trend').querySelectorAll('rect')).toHaveLength(3);
    expect(within(tiles).getByTestId('dash-geared-change')).toHaveTextContent(/\+2 since last session/);
  });

  it('says so when nothing was imported or compared yet (DB2)', () => {
    setup();
    render(<DashboardPage />);
    expect(screen.getByTestId('dash-tile-change')).toHaveTextContent('No import recorded yet');
    expect(screen.getByTestId('dash-geared-change')).toHaveTextContent('Changes since your last session show here');
  });

  it('has sort chips, a grade bar per row and a real Show all button (DB4)', async () => {
    const user = userEvent.setup();
    setup();
    render(<DashboardPage />);
    const sort = screen.getByTestId('dash-char-sort');
    expect(within(sort).getAllByRole('button').map((b) => b.textContent)).toEqual(['Build rank', 'Newest', 'Recently added', 'Level']);
    expect(within(sort).getByRole('button', { name: 'Build rank' })).toHaveClass('on');
    await user.click(within(sort).getByRole('button', { name: 'Level' }));
    expect(within(sort).getByRole('button', { name: 'Level' })).toHaveClass('on');
    const before = screen.getAllByTestId('dash-char-row').length;
    expect(screen.getAllByTestId('dash-grade').length).toBeGreaterThan(0);
    const all = screen.getByTestId('dash-char-showall');
    expect(all.tagName).toBe('BUTTON');
    expect(all).toHaveTextContent('Show all');
    await user.click(all);
    expect(all).toHaveTextContent('Only mine');
    expect(screen.getAllByTestId('dash-char-row').length).toBeGreaterThan(before);
  });

  it('lists the suggested relics of the top characters, with pictures (DB6)', () => {
    // these three have suggested relics in the app's relic data (renoa, rin and olga have none)
    setup({ gear: ['adelheid', 'blazebell', 'cassius'] });
    render(<DashboardPage />);
    const widget = screen.getByTestId('dash-relics');
    expect(widget).toHaveTextContent('Suggested relics');
    const rows = within(widget).getAllByTestId('dash-relic-row');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].previousElementSibling?.textContent).toBe('WeaponArmorAccessory');
    for (const row of rows) {
      const strip = row.querySelector('.relic-strip-columns')!;
      expect(Array.from(strip.children, (cell) => cell.getAttribute('data-testid')?.split('-').at(-1)))
        .toEqual(['weapon', 'armor', 'accessory']);
      const pics = within(row).queryAllByTestId('relic-picture').length;
      const emptySlots = within(row).queryAllByText('No suggestion').length;
      expect(pics + emptySlots).toBe(3);
    }
    expect(within(widget).queryAllByTestId('relic-picture').length).toBeGreaterThan(0);
  });

  it('lists only characters that have a suggested relic; Show more opens the rest inside the card (5.0.119)', async () => {
    const user = userEvent.setup();
    setup({ gear: ['adelheid', 'blazebell', 'cassius', 'renoa', 'rin', 'olga'] });
    render(<DashboardPage />);
    const widget = screen.getByTestId('dash-relics');
    // every listed row has at least one picture; nobody is listed with "no good fit" only, and there is no count line or second Relics button
    for (const row of within(widget).queryAllByTestId('dash-relic-row')) {
      expect(within(row).queryAllByTestId('relic-picture').length).toBeGreaterThan(0);
      expect(row).not.toHaveTextContent('Relics: no good fit');
    }
    expect(within(widget).queryByTestId('dash-relics-nofit')).toBeNull();
    expect(within(widget).getAllByRole('button', { name: 'Relics page' })).toHaveLength(1);
    const more = within(widget).queryByTestId('dash-relics-more');
    if (more) {
      const before = within(widget).getAllByTestId('dash-relic-row').length;
      await user.click(more);
      expect(within(widget).getAllByTestId('dash-relic-row').length).toBeGreaterThan(before);
      expect(within(widget).getByTestId('dash-relics-list')).toContainElement(within(widget).getAllByTestId('dash-relic-row').at(-1)!);
      expect(within(widget).getByTestId('dash-relics-more')).toHaveTextContent('Show fewer');
    }
  });

  it('shows recent imports, the pieces changed last and the Keep upgrading? session (DB11)', () => {
    setup({ history: [record('c', '2026-11-20T10:00:00Z', 12)] });
    act(() => useUpgradeWatch.setState({ summary: 'Saw 3 pieces.' }));
    render(<DashboardPage />);
    const box = screen.getByTestId('dash-activity');
    expect(within(box).getAllByTestId('dash-activity-import')[0]).toHaveTextContent('c.json');
    expect(within(box).getAllByTestId('dash-activity-piece')).toHaveLength(5);
    expect(within(box).getByTestId('dash-activity-watch')).toHaveTextContent('Saw 3 pieces.');
  });
});

describe('Dashboard: Spare tile in Do next (DB10)', () => {
  it('shows the Spare count from the Storage Assessment and opens it', async () => {
    const user = userEvent.setup();
    setup({ gear: [] });
    const account = useApp.getState().account;
    const spare = verdictCounts(new Map(account.inventory.filter((f) => !f.equippedBy).map((f) => [f.id, assessInventory(gd, account).get(f.id)!] as const))).spare;
    render(<DashboardPage />);
    const tile = screen.queryByTestId('dash-next-spare');
    if (spare > 0) {
      expect(tile).toHaveTextContent(`${spare.toLocaleString()} spare pieces`);
      await user.click(tile!);
      expect(useUi.getState().page).toBe('assessment');
    } else expect(tile).toBeNull();
  });
});

describe('Dashboard: customise (DB12)', () => {
  it('hides and moves sections, and remembers the layout', async () => {
    const user = userEvent.setup();
    setup();
    render(<DashboardPage />);
    expect(screen.queryByTestId('dash-customize')).toBeNull();
    expect(screen.getByTestId('dash-activity')).toBeInTheDocument();
    await user.click(screen.getByTestId('dash-customize-toggle'));
    await user.click(screen.getByTestId('dash-layout-toggle-activity'));
    expect(screen.queryByTestId('dash-activity')).toBeNull();
    // move "Totals" above "Best-built characters"
    await user.click(screen.getByTestId('dash-layout-up-tiles'));
    const order = [...screen.getByTestId('dash-widgets').children].map((el) => el.getAttribute('data-widget'));
    expect(order.indexOf('tiles')).toBeLessThan(order.indexOf('top'));
    const saved = JSON.parse(localStorage.getItem('czno.dashboardLayout')!) as { order: string[]; hidden: string[] };
    expect(saved.hidden).toEqual(['activity']);
    expect(saved.order.indexOf('tiles')).toBeLessThan(saved.order.indexOf('top'));
    // a fresh page load keeps it, and Reset brings everything back
    cleanup();
    render(<DashboardPage />);
    expect(screen.queryByTestId('dash-activity')).toBeNull();
    await user.click(screen.getByTestId('dash-customize-toggle'));
    await user.click(screen.getByTestId('dash-layout-reset'));
    expect(screen.getByTestId('dash-activity')).toBeInTheDocument();
  });
});
