/**
 * Updates (1.0 round): the desktop app can look for a newer version, show what changed and install it after a click.
 * Nothing installs by itself. Hidden in the web build and anywhere the desktop updater is missing.
 */
import { create } from 'zustand';
import type { UpdateChannel, UpdateResult } from '../shared/czno-api';
import { useApp } from '../state/store';
import { useUi } from '../state/ui';
import { isBetaVersion, shortVersion } from './changelog';
import { OFFICIAL_URL, openLink } from './links';
import { openSettingsTab } from './settingsNav';
import { readPref, writePref } from './pagePrefs';

export const LAST_CHECK_KEY = 'czno.updateLastCheck';
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
export const RELEASE_PAGE_URL = `${OFFICIAL_URL}/releases/latest`;

/** The updater exists only in the desktop app (not the web build). */
export function updatesSupported(): boolean {
  return !__WEB_BUILD__ && typeof window !== 'undefined' && !!window.czno?.app?.updateCheck;
}

/**
 * The update channel in use: the saved choice, else Stable, except a beta build starts on Beta so testers keep
 * getting betas. Switching to Stable never downgrades; the app only installs a newer version.
 */
export function currentChannel(): UpdateChannel {
  const saved = useApp.getState().account.settings.updateChannel;
  return saved === 'stable' || saved === 'beta' ? saved : isBetaVersion(__APP_VERSION__) ? 'beta' : 'stable';
}

/** Whether the "Check for updates" entry points show: the desktop updater exists and this copy has a feed to read. */
export function updatesReachable(): boolean {
  if (!updatesSupported()) return false;
  if (useApp.getState().appInfo?.updateFeed === false) return false;
  return useUpdates.getState().phase !== 'off';
}

/** The label for a known newer version in tight places ("1.0.1" or "1.0.1 beta"). */
/** Sidebar / toast label. Betas before a release all read "1.0.0 beta", so a beta just says a new beta is out. */
export const updateLabel = (version: string): string => (isBetaVersion(version) ? 'New beta available' : `Update ${shortVersion(version)} available`);

export type UpdatePhase = 'idle' | 'checking' | 'none' | 'off' | 'update' | 'installing' | 'error';
export interface UpdateInfo { version: string; date: string; notes: string[]; pageUrl: string }

interface UpdatesUi {
  phase: UpdatePhase;
  info: UpdateInfo | null;
  /** "Later" was pressed: the card folds into one line until the next check. */
  later: boolean;
  message: string;
  /** What failed, so the page can offer the release page when the folder cannot be written. */
  errorKind: string;
  /** The Stable feed has no release yet (not an error). */
  noRelease: boolean;
  check(): Promise<UpdateResult | null>;
  install(): Promise<void>;
  setLater(v: boolean): void;
}

function recordCheck(now = Date.now()): void {
  writePref(LAST_CHECK_KEY, now);
}

export const useUpdates = create<UpdatesUi>((set, get) => ({
  phase: 'idle',
  info: null,
  later: false,
  message: '',
  errorKind: '',
  noRelease: false,
  setLater: (later) => set({ later }),
  async check() {
    if (!updatesSupported() || get().phase === 'checking' || get().phase === 'installing') return null;
    set({ phase: 'checking', message: '', errorKind: '', later: false, noRelease: false });
    recordCheck();
    let result: UpdateResult;
    try {
      result = await window.czno!.app.updateCheck!(currentChannel());
    } catch {
      result = { status: 'error', ok: false, kind: 'other', message: "Couldn't check for updates." };
    }
    if (result.status === 'update') set({ phase: 'update', info: { version: result.version, date: result.date, notes: result.notes ?? [], pageUrl: result.pageUrl || RELEASE_PAGE_URL } });
    else if (result.status === 'error') set({ phase: 'error', message: result.message, errorKind: result.kind });
    else set({ phase: result.status === 'off' ? 'off' : 'none', info: null, noRelease: result.status === 'none' && !!result.noRelease });
    return result;
  },
  async install() {
    if (!updatesSupported() || !window.czno!.app.updateInstall || get().phase === 'installing') return;
    set({ phase: 'installing', message: '', errorKind: '' });
    let result: UpdateResult;
    try {
      result = await window.czno!.app.updateInstall!(currentChannel());
    } catch {
      result = { status: 'error', ok: false, kind: 'other', message: "The update didn't install. Nothing was changed." };
    }
    if (result.status === 'installing') {
      // The new copy is already starting; closing this one the normal way saves everything first.
      try { await window.czno!.app.requestClose?.(); } catch { /* the new copy waits for this one to exit */ }
      // If the close was cancelled or failed this copy is still here: say so instead of staying on "Installing".
      setTimeout(() => {
        if (get().phase === 'installing') set({ phase: 'error', message: 'Close the app to finish the update.', errorKind: 'other' });
      }, CLOSE_WAIT_MS);
      return;
    }
    if (result.status === 'error') set({ phase: 'error', message: result.message, errorKind: result.kind });
    else set({ phase: result.status === 'update' ? 'update' : 'none' });
  },
}));

export function openReleasePage(): void {
  openLink(useUpdates.getState().info?.pageUrl || RELEASE_PAGE_URL);
}

/** How long the old copy gets to close after an install starts before the screen asks the owner to close it. */
const CLOSE_WAIT_MS = 6000;

export const updatesOnAtStart = (): boolean => useApp.getState().account.settings.checkForUpdates !== false;

/** Whether the automatic check is due: the toggle is on and the last check was over 24 hours ago. */
export function launchCheckDue(now = Date.now()): boolean {
  if (!updatesOnAtStart()) return false;
  const last = readPref<number>(LAST_CHECK_KEY, 0, (v): v is number => typeof v === 'number' && Number.isFinite(v));
  return now - last >= CHECK_EVERY_MS || last > now;
}

/**
 * At start-up of a release build: at most one quiet check a day. A newer version shows one toast; nothing else is
 * shown (no "up to date", no errors) and nothing is installed.
 */
export async function runLaunchUpdateCheck(now = Date.now()): Promise<void> {
  if (!updatesSupported() || !launchCheckDue(now)) return;
  let release = false;
  try { release = !!(await window.czno!.app.info()).release; } catch { /* treated as a test build */ }
  if (!release) return;
  const result = await useUpdates.getState().check();
  if (result?.status !== 'update') return;
  useUi.getState().toast(updateLabel(result.version), 'info', 'update-available', { label: 'See update', run: () => openSettingsTab('about') });
}

/** The sidebar entry and the version label: open Settings > About and run a check there. */
export function checkForUpdatesNow(): void {
  if (!updatesReachable()) return;
  openSettingsTab('about');
  void useUpdates.getState().check();
}
