// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { MODE_LABEL } from '@/domain/teams/bosses';
import { fsoGroups, liveFsoGroup, repeatedMembers, RIFT_LIVE, suggestFso, suggestRift, TEAM_SIZE } from '@/domain/teams/modes';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { TeamsPage } from '@/ui/pages/TeamsPage';

const gd = bundledGameData();
const owned = new Set(gd.characters.map((c) => c.id));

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

describe('Teams by game mode: data (the owner, 2026-11-22)', () => {
  it('labels the modes as the game does', () => {
    expect(MODE_LABEL).toEqual({ chaos: 'Chaos', sortie: 'Full-Scale Offensive', rift: 'The Great Rift' });
  });

  it('opens Full-Scale Offensive on the rotation the owner saw in game: Suppressed Servant, Aavarck, Woman Within the Fog', () => {
    const live = liveFsoGroup(fsoGroups())!;
    expect(live).toMatchObject({ season: 5, half: 2 });
    expect(live.bosses.map((b) => b.name).sort()).toEqual(['Aavarck', 'Suppressed Servant', 'Woman Within the Fog']);
  });

  it('suggests one team per boss with no character twice, at most 3 each, each for its boss attribute', () => {
    const live = liveFsoGroup()!;
    const row = suggestFso(gd, { owned }, live.bosses);
    expect(row).toHaveLength(3);
    const teams = row.map((t) => t?.members ?? []);
    expect(teams.every((m) => m.length > 0 && m.length <= TEAM_SIZE)).toBe(true);
    expect(repeatedMembers(teams)).toEqual([]);
    // Characters already placed by hand are never suggested again.
    const taken = new Set(teams[0]);
    expect(suggestFso(gd, { owned }, live.bosses, taken).flatMap((t) => t?.members ?? []).some((m) => taken.has(m))).toBe(false);
  });

  it('The Great Rift: Vanguard and Rearguard share nobody; the table is from the game screen and ranks Instinct before Justice', () => {
    expect(RIFT_LIVE.amplify).toEqual([{ attribute: 'instinct', percent: 50 }, { attribute: 'justice', percent: 30 }]);
    expect(RIFT_LIVE.turns).toEqual({ vanguard: 10, rearguard: 5, carryOverMax: 3 });
    const [van, rear] = suggestRift(gd, { owned });
    expect(van && rear).toBeTruthy();
    expect(repeatedMembers([van!.members, rear!.members])).toEqual([]);
    expect(gd.characterById[van!.main]?.attribute).toBe('instinct');
  });

  it('finds characters that sit in two teams', () => {
    expect(repeatedMembers([['a', 'b', null], ['c', 'a', null]])).toEqual(['a']);
    expect(repeatedMembers([['a', null, null], ['b', null, null]])).toEqual([]);
  });
});

describe('Teams page by game mode', () => {
  it('switches mode, remembers it, and Full-Scale Offensive shows 3 bosses with 3 slots and a counter', async () => {
    render(<TeamsPage />);
    expect(screen.getByTestId('page-teams')).toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId('teams-mode')).getByText('Full-Scale Offensive'));
    const plan = screen.getByTestId('plan-fso');
    expect(within(plan).getByTestId('plan-counter')).toHaveTextContent('0 / 9');
    expect(within(plan).getAllByTestId(/^plan-slot-/)).toHaveLength(9);
    expect(plan).toHaveTextContent(/appear to match a Full-Scale Offensive rotation/);
    cleanup();
    render(<TeamsPage />);
    expect(screen.getByTestId('plan-fso')).toBeInTheDocument();
  });

  it('click a slot then a character; a placed character leaves the roster list; Suggest fills the empty teams with nobody twice', async () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    render(<TeamsPage />);
    const id = gd.characters[0].id;
    await userEvent.click(screen.getByTestId('plan-slot-1-0'));
    await userEvent.click(screen.getByTestId(`plan-char-${id}`));
    expect(within(screen.getByTestId('plan-slot-1-0')).getByText(gd.characters[0].name)).toBeInTheDocument();
    expect(screen.queryByTestId(`plan-char-${id}`)).toBeNull();
    // removing it from its team brings it back
    await userEvent.click(within(screen.getByTestId('plan-slot-1-0')).getByTestId('plan-remove'));
    expect(screen.getByTestId(`plan-char-${id}`)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('plan-slot-1-0'));
    await userEvent.click(screen.getByTestId(`plan-char-${id}`));
    expect(screen.getByTestId('plan-counter')).toHaveTextContent('1 / 9');
    await userEvent.click(screen.getByTestId('plan-suggest'));
    const counter = Number(screen.getByTestId('plan-counter').textContent!.split('/')[0]);
    expect(counter).toBeGreaterThan(1);
    const names = screen.getAllByTestId(/^plan-slot-/).map((s) => s.getAttribute('aria-label')!.split(',')[0]).filter((n) => !n.startsWith('Empty'));
    expect(new Set(names).size).toBe(names.length);
    // The hand-placed member stayed where it was.
    expect(within(screen.getByTestId('plan-slot-1-0')).getByText(gd.characters[0].name)).toBeInTheDocument();
    expect(screen.queryByTestId('plan-repeats')).toBeNull();
    // Each member shows its role tags; the planner shows no relics (5.0.119).
    expect(screen.getAllByTestId('plan-role').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('plan-main')).queryAllByTestId('relic-picture')).toHaveLength(0);
    expect(within(screen.getByTestId('plan-main')).queryAllByText(/no good fit/)).toHaveLength(0);
  });

  it('dragging a character onto a slot moves it there (never into two teams)', () => {
    localStorage.setItem('czno.teamsMode', 'fso');
    render(<TeamsPage />);
    const id = gd.characters[1].id;
    const drop = (slot: string) => {
      const data = new Map<string, string>([['text/x-czno-character', id]]);
      fireEvent.drop(screen.getByTestId(slot), { dataTransfer: { getData: (k: string) => data.get(k) ?? '' } });
    };
    drop('plan-slot-0-0');
    drop('plan-slot-2-1');
    expect(screen.getByTestId('plan-slot-0-0')).toHaveAttribute('aria-label', 'Empty slot 1');
    expect(screen.getByTestId('plan-slot-2-1')).toHaveAttribute('aria-label', `${gd.characters[1].name}, slot 2`);
    expect(screen.getByTestId('plan-counter')).toHaveTextContent('1 / 9');
  });

  it('The Great Rift: Vanguard and Rearguard, the rules from the game screen, and the tips under their own heading', async () => {
    localStorage.setItem('czno.teamsMode', 'rift');
    render(<TeamsPage />);
    expect(screen.getByTestId('plan-counter')).toHaveTextContent('0 / 6');
    expect(screen.getByTestId('plan-vanguard')).toHaveTextContent('10 turns');
    expect(screen.getByTestId('plan-rearguard')).toHaveTextContent('5 turns');
    const rules = screen.getByTestId('rift-rules');
    expect(rules).toHaveTextContent('Last checked 2026-11-22');
    expect(rules).toHaveTextContent(/3 Safeguard/);
    // The recorded rules and the tips show (the tips under their own heading); the old capture to-do is gone.
    expect(rules).toHaveTextContent(/Increase Damage Amount of Instinct Combatants by 50%/);
    expect(screen.getByTestId('rift-tips-heading')).toHaveTextContent('Tips');
    expect(screen.getByTestId('rift-tips-list')).toHaveTextContent(/Avoid raising card costs/);
    expect(rules).not.toHaveTextContent(/Read in game/);
    expect(screen.queryByTestId('rift-read-in-game')).toBeNull();
    const toggle = screen.getByTestId('rift-tips-toggle');
    await userEvent.click(toggle);
    expect(toggle).toHaveTextContent('Show less');
    await userEvent.click(toggle);
    expect(toggle).toHaveTextContent('Show all');
    await userEvent.click(screen.getByTestId('plan-suggest'));
    expect(Number(screen.getByTestId('plan-counter').textContent!.split('/')[0])).toBeGreaterThan(3);
    expect(screen.queryByTestId('plan-repeats')).toBeNull();
    expect(screen.getByTestId('plan-suggest')).toBeDisabled();
  });
});
