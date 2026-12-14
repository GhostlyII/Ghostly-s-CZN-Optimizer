// Type of the narrow bridge exposed by electron/preload.ts as `window.czno`.
// Keep this in sync with electron/preload.ts and the handlers in electron/main.ts.
import type { ScreenReadReply, ScreenReadRequest } from '../domain/ocr/fragmentScreen';
import type { ScanRegionHashReply, ScanRegionHashRequest } from '../scanner/tauri/scan';
import type { BackupInfo, LoadResult, PreserveResult, SaveResult } from '../persistence/adapters';

export interface AppInfo {
  version: string;
  dataDir: string;
  backupDir: string;
  isPackaged: boolean;
  portable: boolean;
  /** Running as administrator (Tauri); shown as a badge so it is never assumed. */
  elevated?: boolean;
  /** Started with Ctrl+Alt held: using an empty throwaway account folder in Temp (R10). */
  cleanSlate?: boolean;
  /** Started by an update (the old copy launched this one with --updated); Tauri only. */
  updated?: boolean;
  /** A release build: only these check GitHub for updates on their own. Test builds stay offline. Tauri only. */
  release?: boolean;
  /** An update feed exists for this copy: a release build, or a test build with update-feed.txt beside it. Tauri only. */
  updateFeed?: boolean;
  electron: string;
  runtime?: 'electron' | 'tauri';
  platform: string;
  cpuModel?: string;
  cpuThreads?: number;
  totalMemGB?: number;
}

/** Which feed the app follows: full releases only, or betas as well (a beta feed also points to newer releases). */
export type UpdateChannel = 'stable' | 'beta';

/** What the update check or install says (Tauri only). */
export type UpdateResult =
  | { status: 'off'; current?: string }
  | { status: 'none'; current?: string; /** The Stable feed does not exist yet (no full release published). */ noRelease?: boolean }
  | { status: 'update'; current: string; version: string; date: string; notes: string[]; pageUrl: string }
  | { status: 'installing'; ok: true; version: string }
  | { status: 'error'; ok: false; kind: 'network' | 'feed' | 'setup' | 'verify' | 'folder' | 'other'; message: string; pageUrl?: string };

/** Result wrapper of the scan IPC handlers. */
export type ScanResult<T> = { ok: true; result: T } | { ok: false; error: string };

export interface ScanWindow {
  hwnd: string;
  exists: boolean;
  title?: string;
  pid?: number;
  process?: string;
  minimized?: boolean;
  client?: { x: number; y: number; width: number; height: number };
  /** "yes" | "no" | "unknown" (Windows would not say, which usually means administrator). */
  elevated?: string;
}

export interface ScanInput {
  lastInput: number;
  now: number;
  cursor: { x: number; y: number };
}

export interface CznoApi {
  accountSync?: {
    request(action: 'status' | 'install' | 'trust' | 'remove' | 'recover' | 'start' | 'stop' | 'snapshot' | 'forceend', payload?: Record<string, unknown>): Promise<unknown>;
  };
  isElectron: boolean;
  runtime?: 'electron' | 'tauri';
  scan: {
    selfElevated(): Promise<ScanResult<string>>;
    /** Resolves with the window the player clicks into next (within a minute, or `timeoutMs`), or null. */
    pickWindow(timeoutMs?: number): Promise<ScanResult<ScanWindow | null>>;
    window(hwnd: string): Promise<ScanResult<ScanWindow>>;
    /** The window in front right now (desktop app); lets the overlays hide while the game is not in front. Optional. */
    foreground?(): Promise<ScanResult<ScanWindow>>;
    /**
     * Brings the game window forward at Start (desktop app). Only the window this app last began a scan with,
     * only while it is still the same program; status "focused" or the reason it did nothing
     * ("unknown-window" | "gone" | "other-program" | "no-client" | "refused"). Optional: without it the player switches by hand.
     */
    focusGame?(hwnd: string, process: string): Promise<ScanResult<{ status: string }>>;
    begin(hwnd: string): Promise<ScanResult<void>>;
    end(): Promise<ScanResult<void>>;
    read(req: ScreenReadRequest & { hwnd: string }): Promise<ScanResult<ScreenReadReply & { ms: number }>>;
    /** Native capture + hash of one region of the game window (desktop app): a cheap "did this area change?" check, no OCR. Optional: without it the watcher polls with quick reads. */
    hashRegion?(req: ScanRegionHashRequest): Promise<ScanResult<ScanRegionHashReply>>;
    input(): Promise<ScanResult<ScanInput>>;
    click(hwnd: string, refWidth: number, refHeight: number, x: number, y: number): Promise<ScanResult<{ status: string; lastInput: number }>>;
    /** Press-and-drag inside the game window (scrolls the fragment list). */
    drag(hwnd: string, refWidth: number, refHeight: number, x1: number, y1: number, x2: number, y2: number): Promise<ScanResult<{ status: string; lastInput: number }>>;
    selfTest(dataUrl: string): Promise<ScanResult<string>>;
    focusApp(): Promise<void>;
    restartAsAdmin(): Promise<ScanResult<void>>;
  };
  /** Profiles: one per game account, each with its own data folder (desktop app only). */
  profiles?: {
    list(): Promise<ProfileList>;
    create(name: string): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
    rename(id: string, name: string): Promise<{ ok: true } | { ok: false; error: string }>;
    /** Sets (or, with null, removes) the profile's picture. */
    setPicture(id: string, picture: ProfilePicture | null): Promise<{ ok: true } | { ok: false; error: string }>;
    /** Makes the profile the open one; the page then reloads to load its data. */
    switch(id: string): Promise<{ ok: true } | { ok: false; error: string }>;
    remove(id: string): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  storage: {
    load(): Promise<LoadResult>;
    save(json: string): Promise<SaveResult>;
    preserveUnreadable(): Promise<PreserveResult>;
    /** Settings every profile shares; `main` is Main's account file while no shared file exists yet. */
    loadShared?(): Promise<{ ok: true; json: string | null; main: string | null }>;
    saveShared?(json: string): Promise<{ ok: boolean; error?: string }>;
  };
  backups: {
    list(): Promise<BackupInfo[]>;
    create(kind: string, label?: string, json?: string): Promise<{ ok: true; backup: BackupInfo } | { ok: false; error: string }>;
    read(id: string): Promise<{ ok: true; json: string } | { ok: false; error: string }>;
    remove(id: string): Promise<{ ok: boolean; error?: string }>;
    openFolder(): Promise<string>;
  };
  files: {
    saveText(defaultName: string, text: string): Promise<{ canceled: boolean; path?: string }>;
    savePng(defaultName: string, dataUrl: string): Promise<{ canceled: boolean; path?: string; error?: string }>;
    /** `start: 'snapshots'` opens the dialog in the synced-snapshots folder (Import). */
    openText(start?: 'snapshots'): Promise<{ canceled: boolean; name?: string; text?: string; error?: string }>;
    openImages(multi: boolean): Promise<{ canceled: boolean; files: { name: string; dataUrl: string }[] }>;
  };
  background: {
    get(): Promise<string | null>;
    set(dataUrl: string): Promise<{ ok: boolean; error?: string }>;
    remove(): Promise<{ ok: boolean }>;
  };
  portraits: {
    list(): Promise<Record<string, string>>;
    set(characterId: string, dataUrl: string): Promise<{ ok: boolean; error?: string }>;
    remove(characterId: string): Promise<{ ok: boolean }>;
  };
  app: {
    info(): Promise<AppInfo>;
    openDataFolder(): Promise<string>;
    /** Appends to the local error log (data folder/logs), with an optional screen picture. */
    log(entry: { kind: string; message: string; details?: string }, pngDataUrl?: string | null): Promise<{ ok: true; picture: string | null } | { ok: false; error: string }>;
    openLogsFolder(): Promise<string>;
    /** Writes a dated crash report (crash-YYYY-MM-DD_HH-MM-SS.log) to the CZN-Optimizer-Crash-Reports folder beside the app. Tauri only. */
    crashReport?(text: string): Promise<{ ok: true; name: string; path: string } | { ok: false; error: string }>;
    openCrashReports?(): Promise<string>;
    /** The CZN-Optimizer-Snapshots folder with every saved sync capture. */
    openSnapshotsFolder?(): Promise<string>;
    /** Plain-text app and error-log summary for bug reports (no account data). Tauri only. */
    diagnostics?(): Promise<string>;
    openDocs(): Promise<string>;
    /** Looks for a newer version (release builds: GitHub; test builds: only update-feed.txt beside the exe). Tauri only. */
    updateCheck?(channel: UpdateChannel): Promise<UpdateResult>;
    /** Downloads, verifies and swaps in the newest version, then starts it. The page then closes this copy. Tauri only. */
    updateInstall?(channel: UpdateChannel): Promise<UpdateResult>;
    openExternal(url: string): Promise<void>;
    onBeforeClose(callback: () => void | Promise<void>): () => void;
    /** Requests the same graceful close as the window close button. */
    requestClose?(): Promise<void>;
    cancelClose?(): Promise<void>;
    closeReady(): void;
    setAlwaysOnTop(on: boolean): Promise<void>;
    /** Back to the default 1600×900 window, centred on its screen. Tauri only. */
    resetWindowSize?(): Promise<void>;
    setZoom(factor: number): void;
    smokeReport(report: unknown): void;
  };
}

declare global {
  interface Window {
    czno?: CznoApi;
  }
}

export interface ProfileInfo {
  id: string;
  name: string;
  createdAt: string | null;
  /** When the profile's data was last saved (its account file's time). */
  savedAt: string | null;
  /** Optional picture for the profile list (a character's chibi face); absent = the colour and initial. */
  picture?: ProfilePicture | null;
}
/** A profile's picture. More kinds (stickers) can be added later. */
export interface ProfilePicture {
  kind: 'character';
  id: string;
}
export interface ProfileList {
  active: string;
  profiles: ProfileInfo[];
}
