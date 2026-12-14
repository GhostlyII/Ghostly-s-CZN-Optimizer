import { create } from 'zustand';
import type { PageId } from '../state/ui';
import { readPref, writePref } from './pagePrefs';

/**
 * First-run tutorial (5.0.134): an 8-step tour across the pages a new player needs, in the order they need them (get the
 * fragments in, read them, build a character, optimize, then the Dashboard). Starts by itself only on a fresh start (desktop
 * app, disclaimer not yet acknowledged, no fragments, tour never finished); "Restart Tutorial" in Quick Search and Settings
 * starts it any time. Esc pressed 3 times quickly skips it; a single Esc does nothing.
 */

export interface TourStep {
  id: string;
  /** The page the step opens; none = stay where the player is (welcome and finish). */
  page?: PageId;
  /** CSS selectors of the element to highlight, first match wins; none (or nothing found) = a centred bubble. */
  targets?: string[];
  title: string;
  body: string;
  /** Shown instead of body while the inventory is empty. */
  bodyEmpty?: string;
  /** Used instead of targets while the inventory is empty (Pre-1.0: point at the first real action). */
  targetsEmpty?: string[];
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Ghostly’s CZN Optimizer',
    body: 'It rates your Memory Fragments and finds the best builds for each character. The app is free: if anyone charged you for it, you were scammed. This short tour shows where everything is.',
  },
  {
    id: 'import',
    page: 'import',
    targets: ['[data-testid="account-sync"]', '[data-testid="nav-import"]'],
    title: 'First, get your fragments in',
    body: 'Sync from game reads your fragments, characters, partners and Save Data. You can also import a file from another tool. Come back here to update.',
  },
  {
    id: 'inventory',
    page: 'inventory',
    targets: ['[data-testid="nav-inventory"]'],
    title: 'Inventory: every fragment, graded',
    body: 'Grade shows how well a fragment fits your characters. Roll quality shows how lucky its rolls were.',
    bodyEmpty: 'Your fragments appear here once they are in. Grade shows how well each one fits your characters. Roll quality shows how lucky its rolls were.',
  },
  {
    id: 'assessment',
    page: 'assessment',
    targets: ['[data-testid="tab-assessment"]', '[data-testid="nav-inventory"]'],
    title: 'Fragment Analysis: keep, upgrade or discard',
    body: 'This tab sorts your pieces into Keep, Enhance, Spare and Discard. Review the reason before marking anything in game.',
  },
  {
    id: 'characters',
    page: 'characters',
    targets: ['[data-testid="owned-picker-open"]', '[data-testid="nav-characters"]'],
    title: 'Characters',
    body: 'Mark who you own with Which do you own?, then open a character to see their build, stats, grade and partner.',
  },
  {
    id: 'optimizer',
    page: 'optimizer',
    targets: ['[data-testid="opt-run"]', '[data-testid="nav-optimizer"]'],
    targetsEmpty: ['[data-testid="nav-import"]'],
    title: 'Optimizer: find a build from your fragments',
    body: 'Pick a character and press Optimize. Then use Equip in app to apply a result to your profile, or Guided equip in game (desktop app only).',
    bodyEmpty: 'Once your fragments are in (Import / Export), pick a character here and press Optimize.',
  },
  {
    id: 'dashboard',
    page: 'dashboard',
    targets: ['[data-testid="dash-get-started"]', '[data-testid="dash-next"]', '[data-testid="nav-dashboard"]'],
    title: 'Dashboard: start here each time',
    body: 'Do next lists what to do: pieces to discard or upgrade, and characters below their recommended build.',
    bodyEmpty: 'Get started shows the quickest way to add your fragments. Load sample inventory lets you try the app first.',
  },
  {
    id: 'finish',
    title: 'You’re set',
    body: 'Relics lists the game’s relics by Chaos world; Teams suggests teams from your roster. Restart this tutorial any time from Quick Search (Ctrl+K) or Settings, and tell us what you think with Feedback in the sidebar.',
    bodyEmpty: 'Next: bring your fragments in with Import / Export. Relics and Teams are in the sidebar. Restart this tutorial any time from Quick Search (Ctrl+K) or Settings; Feedback is in the sidebar too.',
  },
];

/**
 * Whether the tutorial starts by itself (5.0.134, web 2026-11-29): the desktop app or the browser build (a plain browser run of the dev
 * server, tests and render scripts is neither, so they never get the overlay), not in the smoke test, a first start only (the disclaimer
 * not acknowledged before), never finished or skipped, and no fragments yet.
 */
export function shouldAutoStartTour(o: { desktop: boolean; web: boolean; smoke: boolean; existingUser: boolean; done: boolean; fragments: number; pending?: boolean }): boolean {
  if (!(o.desktop || o.web) || o.smoke || o.done) return false;
  // Pre-1.0 (the desktop shell tutorial review): a mandatory first run that was interrupted (app closed mid-tour) starts again.
  if (o.pending) return true;
  return !o.existingUser && o.fragments === 0;
}

const DONE_KEY = 'czno.tour.done';
const PENDING_KEY = 'czno.tour.pending';

export function readTourPending(): boolean {
  return readPref<boolean>(PENDING_KEY, false, (v): v is boolean => typeof v === 'boolean');
}

export function readTourDone(): boolean {
  return readPref<boolean>(DONE_KEY, false, (v): v is boolean => typeof v === 'boolean');
}

/** Three Esc presses within this many ms skip the tour. */
export const ESC_SKIP_WINDOW_MS = 1500;

/** True when the last three presses (times in ms) fall inside the skip window. */
export function isEscSkip(presses: number[]): boolean {
  return presses.length >= 3 && presses[presses.length - 1] - presses[presses.length - 3] <= ESC_SKIP_WINDOW_MS;
}

interface TourUi {
  open: boolean;
  step: number;
  /** Release 1.0 (the owner 2026-12-12): the first-run tour cannot be skipped; a tour started again later (Restart / Replay) can. */
  mandatory: boolean;
  start(opts?: { mandatory?: boolean }): void;
  next(): void;
  back(): void;
  /** Ends the tour (finished or skipped); it does not start by itself again. */
  end(): void;
}

export const useTour = create<TourUi>((set, get) => ({
  open: false,
  step: 0,
  mandatory: false,
  start: (opts) => {
    if (opts?.mandatory) writePref(PENDING_KEY, true);
    set({ open: true, step: 0, mandatory: !!opts?.mandatory });
  },
  next: () => {
    const { step } = get();
    if (step >= TOUR_STEPS.length - 1) get().end();
    else set({ step: step + 1 });
  },
  back: () => set((s) => ({ step: Math.max(0, s.step - 1) })),
  end: () => {
    writePref(DONE_KEY, true);
    writePref(PENDING_KEY, false);
    set({ open: false, step: 0, mandatory: false });
  },
}));
