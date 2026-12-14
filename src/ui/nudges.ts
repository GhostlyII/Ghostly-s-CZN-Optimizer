import { create } from 'zustand';
import { readPref, writePref } from './pagePrefs';
import { useTour } from './tour';

/**
 * Two gentle corner cards (5.0.135, the owner 2026-11-29), never both in one session and never while the tutorial is open:
 *
 * - Welcome back: after 14+ days away (a returning player, not a new one), once per absence. Buttons: What's new, Replay tutorial,
 *   Dismiss, Don't ask again.
 * - Ko-fi reminder: first after the 10th launch AND 7+ days since first use, only at a good moment (an optimized build equipped, an
 *   import finished), never at start-up. "Maybe later" snoozes it 60 days; at most 3 times ever; never again after Ko-fi or
 *   "Don't show again". The app stays free; this unlocks nothing.
 *
 * Counts are kept on this PC (app preferences), not in the profile data: they are about the person using this install.
 * The desktop app and the browser build count launches; the dev server, tests and render scripts never do (same gate as the tutorial).
 */

export const WELCOME_AWAY_DAYS = 14;
export const KOFI_MIN_LAUNCHES = 10;
export const KOFI_MIN_DAYS = 7;
export const KOFI_SNOOZE_DAYS = 60;
export const KOFI_MAX_SHOWN = 3;
const DAY = 86_400_000;

export interface NudgeState {
  v: 1;
  launches: number;
  /** ISO time of the first counted launch. */
  firstSeen: string;
  /** ISO time of the most recent counted launch (the one before this session, until startSession moves it). */
  lastSeen: string | null;
  kofiShown: number;
  kofiSnoozeUntil: string | null;
  /** Pressed Support on Ko-fi or Don't show again. */
  kofiDone: boolean;
  /** Don't ask again on the welcome-back card. */
  welcomeOff: boolean;
}

const KEY = 'czno.nudges';
const isState = (v: unknown): v is NudgeState => !!v && typeof v === 'object' && (v as NudgeState).v === 1 && typeof (v as NudgeState).launches === 'number';
export const readNudgeState = (): NudgeState | null => readPref<NudgeState | null>(KEY, null, (v): v is NudgeState | null => v === null || isState(v));
export const writeNudgeState = (s: NudgeState): void => writePref(KEY, s);

/** Counts this launch; `daysAway` is the time since the previous launch (0 on the first one). */
export function startSession(prev: NudgeState | null, now: Date): { state: NudgeState; daysAway: number } {
  const iso = now.toISOString();
  if (!prev) return { state: { v: 1, launches: 1, firstSeen: iso, lastSeen: iso, kofiShown: 0, kofiSnoozeUntil: null, kofiDone: false, welcomeOff: false }, daysAway: 0 };
  const daysAway = prev.lastSeen ? Math.max(0, (now.getTime() - Date.parse(prev.lastSeen)) / DAY) : 0;
  return { state: { ...prev, launches: prev.launches + 1, lastSeen: iso }, daysAway };
}

/** Welcome back: a returning player away 14+ days who has not turned it off. A brand-new player gets the tutorial instead. */
export function shouldWelcome(s: NudgeState, daysAway: number, o: { newUser: boolean }): boolean {
  return !s.welcomeOff && !o.newUser && daysAway >= WELCOME_AWAY_DAYS;
}

/** The Ko-fi card may show at a good moment now. */
export function kofiEligible(s: NudgeState, now: Date): boolean {
  if (s.kofiDone || s.kofiShown >= KOFI_MAX_SHOWN) return false;
  if (s.launches < KOFI_MIN_LAUNCHES) return false;
  if (now.getTime() - Date.parse(s.firstSeen) < KOFI_MIN_DAYS * DAY) return false;
  return !s.kofiSnoozeUntil || now.getTime() >= Date.parse(s.kofiSnoozeUntil);
}

export function afterKofi(s: NudgeState, choice: 'kofi' | 'later' | 'never', now: Date): NudgeState {
  if (choice === 'later') return { ...s, kofiSnoozeUntil: new Date(now.getTime() + KOFI_SNOOZE_DAYS * DAY).toISOString() };
  return { ...s, kofiDone: true, kofiSnoozeUntil: null };
}

interface NudgeUi {
  current: 'welcome' | 'kofi' | null;
  /** A card was shown this session (welcome or Ko-fi): the other one waits for another day. */
  shownThisSession: boolean;
  show(kind: 'welcome' | 'kofi'): void;
  close(): void;
}

export const useNudge = create<NudgeUi>((set) => ({
  current: null,
  shownThisSession: false,
  show: (kind) => set({ current: kind, shownThisSession: true }),
  close: () => set({ current: null }),
}));

/** Whether launches are counted here (desktop app or browser build, not the smoke test); set once at start-up by App. */
let counting = false;

/** App start-up: counts the launch and shows Welcome back when it applies. */
export function startNudges(o: { counting: boolean; newUser: boolean; changelogShown: boolean; now?: Date }): void {
  counting = o.counting;
  if (!counting) return;
  const { state, daysAway } = startSession(readNudgeState(), o.now ?? new Date());
  writeNudgeState(state);
  // A new version's changelog already says what changed; the card would only repeat it.
  if (!o.changelogShown && !useTour.getState().open && shouldWelcome(state, daysAway, { newUser: o.newUser })) useNudge.getState().show('welcome');
}

/** A good moment (an optimized build equipped, an import finished): the Ko-fi card when it applies. */
export function nudgeGoodMoment(now = new Date()): void {
  if (!counting) return;
  const ui = useNudge.getState();
  if (ui.current || ui.shownThisSession || useTour.getState().open) return;
  const s = readNudgeState();
  if (!s || !kofiEligible(s, now)) return;
  // Shown counts as "Maybe later" until a button says otherwise, so a card closed with the app does not come back the next day.
  writeNudgeState({ ...afterKofi(s, 'later', now), kofiShown: s.kofiShown + 1 });
  ui.show('kofi');
}

/** Ko-fi card buttons. */
export function answerKofi(choice: 'kofi' | 'later' | 'never', now = new Date()): void {
  const s = readNudgeState();
  if (s) writeNudgeState(afterKofi(s, choice, now));
  useNudge.getState().close();
}

/** Welcome card's Don't ask again. */
export function welcomeOff(): void {
  const s = readNudgeState();
  if (s) writeNudgeState({ ...s, welcomeOff: true });
  useNudge.getState().close();
}

/** Tests only. */
export function resetNudgesForTests(c = false): void {
  counting = c;
  useNudge.setState({ current: null, shownThisSession: false });
}
