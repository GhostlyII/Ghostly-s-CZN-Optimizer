// @vitest-environment jsdom
// 5.0.135 welcome-back and Ko-fi cards (the owner 2026-11-29): timing rules and buttons.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NudgeCard } from '@/ui/components/NudgeCard';
import {
  afterKofi,
  kofiEligible,
  nudgeGoodMoment,
  readNudgeState,
  resetNudgesForTests,
  shouldWelcome,
  startNudges,
  startSession,
  useNudge,
  writeNudgeState,
  type NudgeState,
} from '@/ui/nudges';
import { KOFI_URL } from '@/ui/links';
import { useTour } from '@/ui/tour';

const day = 86_400_000;
const t0 = new Date('2026-12-01T12:00:00Z');
const at = (days: number) => new Date(t0.getTime() + days * day);
const state = (over: Partial<NudgeState> = {}): NudgeState => ({ v: 1, launches: 10, firstSeen: t0.toISOString(), lastSeen: t0.toISOString(), kofiShown: 0, kofiSnoozeUntil: null, kofiDone: false, welcomeOff: false, ...over });

beforeEach(() => {
  localStorage.clear();
  resetNudgesForTests(false);
  useTour.setState({ open: false, step: 0 });
});
afterEach(() => cleanup());

describe('rules', () => {
  it('counts launches and the days away', () => {
    const first = startSession(null, t0);
    expect(first.state.launches).toBe(1);
    expect(first.daysAway).toBe(0);
    const next = startSession(first.state, at(15));
    expect(next.state.launches).toBe(2);
    expect(Math.round(next.daysAway)).toBe(15);
  });

  it('welcomes back a returning player after 14+ days, never a new one, never after Don\'t ask again', () => {
    expect(shouldWelcome(state(), 14, { newUser: false })).toBe(true);
    expect(shouldWelcome(state(), 13.9, { newUser: false })).toBe(false);
    expect(shouldWelcome(state(), 30, { newUser: true })).toBe(false);
    expect(shouldWelcome(state({ welcomeOff: true }), 30, { newUser: false })).toBe(false);
  });

  it('Ko-fi: 10 launches and 7 days first; snooze 60 days; at most 3 times; never after Ko-fi or Don\'t show again', () => {
    expect(kofiEligible(state({ launches: 9 }), at(30))).toBe(false);
    expect(kofiEligible(state(), at(6.9))).toBe(false);
    expect(kofiEligible(state(), at(7))).toBe(true);
    const later = afterKofi(state({ kofiShown: 1 }), 'later', at(7));
    expect(kofiEligible(later, at(66))).toBe(false);
    expect(kofiEligible(later, at(67))).toBe(true);
    expect(kofiEligible(state({ kofiShown: 3 }), at(100))).toBe(false);
    expect(kofiEligible(afterKofi(state(), 'kofi', at(8)), at(400))).toBe(false);
    expect(kofiEligible(afterKofi(state(), 'never', at(8)), at(400))).toBe(false);
  });
});

describe('start-up and good moments', () => {
  it('counts nothing outside the desktop app and browser build', () => {
    startNudges({ counting: false, newUser: false, changelogShown: false, now: t0 });
    expect(readNudgeState()).toBeNull();
    nudgeGoodMoment(at(100));
    expect(useNudge.getState().current).toBeNull();
  });

  it('shows Welcome back once after 14 days away; the Ko-fi card then waits for another session', () => {
    writeNudgeState(state({ launches: 20, lastSeen: t0.toISOString() }));
    startNudges({ counting: true, newUser: false, changelogShown: false, now: at(20) });
    expect(useNudge.getState().current).toBe('welcome');
    act(() => useNudge.getState().close());
    nudgeGoodMoment(at(20));
    expect(useNudge.getState().current).toBeNull();
  });

  it('skips Welcome back when the changelog already opened or the tutorial runs', () => {
    writeNudgeState(state({ launches: 20 }));
    startNudges({ counting: true, newUser: false, changelogShown: true, now: at(20) });
    expect(useNudge.getState().current).toBeNull();
    resetNudgesForTests(true);
    writeNudgeState(state({ launches: 20 }));
    useTour.setState({ open: true });
    startNudges({ counting: true, newUser: false, changelogShown: false, now: at(20) });
    expect(useNudge.getState().current).toBeNull();
  });

  it('never shows the Ko-fi card at start-up, only at a good moment, and counts each showing', () => {
    writeNudgeState(state({ launches: 12 }));
    startNudges({ counting: true, newUser: false, changelogShown: false, now: at(8) });
    expect(useNudge.getState().current).toBeNull();
    nudgeGoodMoment(at(8));
    expect(useNudge.getState().current).toBe('kofi');
    expect(readNudgeState()!.kofiShown).toBe(1);
    // An ignored card (app closed without a button) also waits 60 days (review 5.0.135).
    expect(kofiEligible(readNudgeState()!, at(60))).toBe(false);
    expect(kofiEligible(readNudgeState()!, at(69))).toBe(true);
  });
});

describe('the cards', () => {
  it('Ko-fi: Maybe later snoozes; Support on Ko-fi opens the page and ends it', async () => {
    resetNudgesForTests(true);
    writeNudgeState(state({ launches: 12 }));
    nudgeGoodMoment(at(8));
    render(<NudgeCard />);
    expect(screen.getByTestId('nudge-kofi')).toHaveTextContent("It's free and always will be");
    await userEvent.click(screen.getByTestId('nudge-later'));
    expect(screen.queryByTestId('nudge-kofi')).toBeNull();
    expect(readNudgeState()!.kofiSnoozeUntil).not.toBeNull();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    act(() => useNudge.getState().show('kofi'));
    await userEvent.click(screen.getByTestId('nudge-kofi-open'));
    expect(open).toHaveBeenCalledWith(KOFI_URL, '_blank', 'noopener');
    expect(readNudgeState()!.kofiDone).toBe(true);
    open.mockRestore();
  });

  it("Welcome back: Replay tutorial starts the tour; Don't ask again turns it off", async () => {
    writeNudgeState(state());
    act(() => useNudge.getState().show('welcome'));
    render(<NudgeCard />);
    await userEvent.click(screen.getByTestId('nudge-replay'));
    expect(useTour.getState().open).toBe(true);
    act(() => useNudge.getState().show('welcome'));
    await userEvent.click(screen.getByTestId('nudge-welcome-off'));
    expect(readNudgeState()!.welcomeOff).toBe(true);
    expect(screen.queryByTestId('nudge-welcome')).toBeNull();
  });
});
