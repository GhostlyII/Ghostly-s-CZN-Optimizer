// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickSearch } from '../helpers/searchSelect';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { LEGACY_PLAN_KEY } from '@/domain/teams/modePlans';
import { bossEntries, saveBossTeam } from '@/domain/teams/bosses';
import { fsoGroups, liveFsoGroup } from '@/domain/teams/modes';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { TeamsPage } from '@/ui/pages/TeamsPage';

const gd = bundledGameData();
const liveKey = `fso:${liveFsoGroup(fsoGroups())!.key}`;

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
});
const plans = () => useApp.getState().account.settings.modePlans ?? {};

describe('Lane C Q33: planner saves into account data', () => {
  it('moves the old browser-storage plan into the account on first load and keeps the old key', () => {
    const [a, b] = [gd.characters[0].id, gd.characters[1].id];
    localStorage.setItem('czno.teamsMode', 'fso');
    localStorage.setItem(LEGACY_PLAN_KEY, JSON.stringify({ [liveKey]: [[a, b, null], [null, null, null], [null, null, null]] }));
    render(<TeamsPage />);
    expect(screen.getByTestId('plan-counter')).toHaveTextContent('2 / 9');
    expect(plans()[liveKey][0]).toEqual([a, b, null]);
    expect(localStorage.getItem(LEGACY_PLAN_KEY)).not.toBeNull();
  });

  it('placing a character writes Settings.modePlans, not browser storage', async () => {
    localStorage.setItem('czno.teamsMode', 'rift');
    render(<TeamsPage />);
    const id = gd.characters[2].id;
    await userEvent.click(screen.getByTestId('plan-slot-0-1'));
    await userEvent.click(screen.getByTestId(`plan-char-${id}`));
    expect(plans()['rift:live'][0][1]).toBe(id);
    expect(localStorage.getItem(LEGACY_PLAN_KEY)).toBeNull();
    // A saved plan comes back after the page is opened again.
    cleanup();
    render(<TeamsPage />);
    expect(screen.getByTestId('plan-counter')).toHaveTextContent('1 / 6');
  });

  it('dragging a placed character onto an occupied slot swaps the two', () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    const [a, b] = [gd.characters[0].id, gd.characters[1].id];
    act(() => useApp.getState().updateSettings({ modePlans: { [liveKey]: [[a, null, null], [null, b, null], [null, null, null]] } }));
    render(<TeamsPage />);
    const data = new Map<string, string>([['text/x-czno-slot', '0:0']]);
    fireEvent.drop(screen.getByTestId('plan-slot-1-1'), { dataTransfer: { getData: (k: string) => data.get(k) ?? '' } });
    expect(plans()[liveKey][0]).toEqual([b, null, null]);
    expect(plans()[liveKey][1]).toEqual([null, a, null]);
    expect(screen.getByTestId('plan-counter')).toHaveTextContent('2 / 9');
  });

  it('copies a team from Full-Scale Offensive to a Rift section, and to a Chaos boss', async () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    const [a, b] = [gd.characters[0].id, gd.characters[1].id];
    act(() => useApp.getState().updateSettings({ modePlans: { [liveKey]: [[a, b, null], [null, null, null], [null, null, null]] } }));
    render(<TeamsPage />);
    await pickSearch(screen.getByTestId('plan-copy-0'), 'rift:1');
    expect(plans()['rift:live'][1]).toEqual([a, b, null]);
    expect(plans()[liveKey][0]).toEqual([a, b, null]);
    const chaos = bossEntries().find((e) => e.mode === 'chaos')!;
    await pickSearch(screen.getByTestId('plan-copy-0'), `chaos:${chaos.id}`);
    expect(useApp.getState().account.settings.bossTeams?.[chaos.id][0].members).toEqual([a, b]);
  });

  it('Chaos saved teams can be named and copied; a 4-member team is refused by a 3-slot mode with nothing changed', async () => {
    const chaos = bossEntries().find((e) => e.mode === 'chaos')!;
    const ids = gd.characters.slice(0, 4).map((c) => c.id);
    let bt = saveBossTeam(undefined, chaos.id, ids.slice(0, 3), '2026-11-27T10:00:00.000Z');
    bt = saveBossTeam(bt, chaos.id, ids, '2026-11-27T11:00:00.000Z');
    act(() => useApp.getState().updateSettings({ bossTeams: bt }));
    localStorage.removeItem('czno.teamsMode');
    localStorage.removeItem('czn.teams.boss');
    render(<TeamsPage />);
    await userEvent.click(screen.getByTestId(`boss-${chaos.id}`));
    const presets = within(screen.getByTestId('team-presets')).getAllByTestId('team-preset');
    expect(presets).toHaveLength(2);
    // The newest (4 members) is first: refused, with a message and no plan written.
    await pickSearch(within(presets[0]).getByTestId('preset-copy-to'), 'rift:0');
    expect(plans()['rift:live']).toBeUndefined();
    expect(useUi.getState().toasts.some((t) => /4 characters/.test(t.text))).toBe(true);
    // The 3-member team is copied.
    await pickSearch(within(presets[1]).getByTestId('preset-copy-to'), 'rift:0');
    expect(plans()['rift:live'][0]).toEqual(ids.slice(0, 3));
    // Name it.
    await userEvent.click(within(presets[1]).getByTestId('preset-rename'));
    await userEvent.type(screen.getByTestId('preset-name-input'), 'Opening team{Enter}');
    expect(useApp.getState().account.settings.bossTeams?.[chaos.id].find((t) => t.members.length === 3)?.name).toBe('Opening team');
    expect(screen.getAllByTestId('preset-name').map((n) => n.textContent)).toContain('Opening team');
  });
});
