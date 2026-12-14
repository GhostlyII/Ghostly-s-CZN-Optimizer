/**
 * The app's `CznoApi.scan` under Tauri (Step 2 of the port, REVIEW-012): same methods, arguments and
 * `{ ok, result | error }` replies as the Electron preload, built on the native scan session
 * (src-scan/capture/src/session.rs) and the WebView screen reader (src/scanner/web/readImage.ts).
 *
 * The desktop bridge creates this with the Tauri `invoke` function and the desktop services it owns
 * (the app's own window handles, focusing the app, administrator restart), and calls `dispose()` when
 * the app closes or restarts. The scan flows in src/state (Game Reader, Checker, Equip for me) are
 * unchanged: they pause on the player's own input by reading `input()`, exactly as under Electron.
 *
 * Native commands used (registered by the desktop shell around one `ScanSession` in app state):
 *   scan_self_elevated() -> string        scan_foreground() -> window info
 *   scan_window(hwnd) -> window info      scan_input() -> { lastInput, now, cursor }
 *   scan_begin(hwnd)                      scan_end()
 *   scan_focus(hwnd, process) -> { status }   (raise the known game window at Start)
 *   scan_click(hwnd, refWidth, refHeight, x, y) -> { status, lastInput }
 *   scan_drag(hwnd, refWidth, refHeight, x1, y1, x2, y2) -> { status, lastInput }
 *   scan_capture(hwnd) -> ArrayBuffer (8-byte width/height header + RGBA)
 *   scan_hash_region(hwnd, refWidth, refHeight, rect) -> { hash, ms }
 *   scan_shutdown()
 * A rejected command (its error string) becomes `{ ok: false, error }`.
 */
import type { CznoApi, ScanInput, ScanResult, ScanWindow } from '../../shared/czno-api';
import { isLauncherProcess } from '../../shared/launcherWindows';
import type { ScreenReadReply, ScreenReadRequest } from '../../domain/ocr/fragmentScreen';
import { BrowserOcr, defaultOcrWorkers, imageFromCapture, readFromImage, type OcrAssets } from '../web/readImage';

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export interface ScanRegionHashRequest {
  hwnd: string;
  refWidth: number;
  refHeight: number;
  rect: { left: number; top: number; width: number; height: number };
}

export interface ScanRegionHashReply {
  /** For equality comparisons within a session. */
  hash: string;
  /** Native capture and hash time, in milliseconds. */
  ms: number;
}

/** Desktop services owned by the desktop shell. */
export interface ScanDesktop {
  /** Handles of this app's own windows (never picked as the game window). */
  ownWindowHandles(): Promise<string[]>;
  focusApp(): Promise<void>;
  restartAsAdmin(): Promise<ScanResult<void>>;
}

export type TauriScan = CznoApi['scan'] & {
  hashRegion(req: ScanRegionHashRequest): Promise<ScanResult<ScanRegionHashReply>>;
  /** Stop everything: end the scan (no more input, priorities restored), stop the helper and the OCR engine. */
  dispose(): Promise<void>;
};

export interface TauriScanOptions {
  /** Where the bundled OCR files are served (default: the app's own /tesseract/, /core/, /ocr/). */
  assets?: OcrAssets;
  /** Picking the game window: how long to wait for the player's click, and how often to look (a minute / 300 ms; the owner, 2026-11-20: 15 s was too short). */
  pickTimeoutMs?: number;
  pickPollMs?: number;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const unreadableWindow = 'Game window is minimized or too small. Restore or resize it and try again.';

function readableClient(client: NonNullable<ScanWindow['client']>): boolean {
  const { width, height } = client;
  // Reading only: an odd shape (ultra-wide, tall) is not refused (the owner, 2026-11-20); only minimized or title-strip clients are.
  return width >= 400 && height >= 300 && width <= 16384 && height <= 16384;
}

async function guard<T>(fn: () => Promise<T>): Promise<ScanResult<T>> {
  try {
    return { ok: true, result: await fn() };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

function defaultAssets(): OcrAssets {
  const base = new URL('.', document.baseURI);
  return { workerPath: new URL('tesseract/worker.min.js', base).href, corePath: new URL('core/tesseract-core-relaxedsimd-lstm.wasm.js', base).href, langPath: new URL('ocr/', base).href };
}

export function createTauriScan(invoke: Invoke, desktop: ScanDesktop, options: TauriScanOptions = {}): TauriScan {
  let engine: BrowserOcr | null = null;
  const ocr = () => (engine ??= new BrowserOcr(options.assets ?? defaultAssets(), defaultOcrWorkers()));
  let disposed = false;
  // One OCR engine changes its settings per read: complete reads and self-tests run one at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  const alive = () => {
    if (disposed) throw new Error('The screen reader has stopped.');
  };
  const pickTimeout = options.pickTimeoutMs ?? 60000;
  const pickPoll = options.pickPollMs ?? 300;

  return {
    selfElevated: () => guard(async () => (alive(), invoke<string>('scan_self_elevated'))),

    /** Waits for a readable window. If only an unsuitable candidate appeared, explain how to restore it. */
    pickWindow: (timeoutMs?: number) =>
      guard(async () => {
        alive();
        const own = await desktop.ownWindowHandles();
        const until = Date.now() + (timeoutMs ?? pickTimeout);
        let unreadable = false;
        while (Date.now() < until && !disposed) {
          const w = await invoke<ScanWindow>('scan_foreground');
          if (w.exists && !own.includes(w.hwnd) && !isLauncherProcess(w.process)) {
            if (!w.minimized && w.client && readableClient(w.client)) return w;
            unreadable ||= !!w.minimized || (w.client?.width ?? 0) > 0;
          }
          await new Promise((r) => setTimeout(r, pickPoll));
        }
        if (unreadable && !disposed) throw new Error(unreadableWindow);
        return null;
      }),

    foreground: () => guard(async () => (alive(), invoke<ScanWindow>('scan_foreground'))),
    window: (hwnd: string) => guard(async () => (alive(), invoke<ScanWindow>('scan_window', { hwnd: String(hwnd) }))),
    focusGame: (hwnd: string, process: string) => guard(async () => (alive(), invoke<{ status: string }>('scan_focus', { hwnd: String(hwnd), process: String(process) }))),
    begin: (hwnd: string) => guard(async () => (alive(), invoke<void>('scan_begin', { hwnd: String(hwnd) }))),
    end: () => guard(() => invoke<void>('scan_end')),
    input: () => guard(async () => (alive(), invoke<ScanInput>('scan_input'))),

    /** Capture the game window and read the requested regions (Electron: ScreenReader.read). */
    read: (req: ScreenReadRequest & { hwnd: string }) =>
      guard(() =>
        serialized(async (): Promise<ScreenReadReply & { ms: number }> => {
          alive();
          const t0 = performance.now();
          const info = await invoke<ScanWindow>('scan_window', { hwnd: String(req.hwnd) });
          if (info.minimized) throw new Error('The game window is minimized.');
          if (!info.exists || !info.client || info.client.width < 320) throw new Error('The game window is gone or too small.');
          if (!readableClient(info.client)) throw new Error(unreadableWindow);
          const image = await imageFromCapture(await invoke<ArrayBuffer>('scan_capture', { hwnd: String(req.hwnd) }));
          const captureMs = Math.round(performance.now() - t0);
          try {
            const res = await readFromImage(image, req, ocr());
            return { ...res, captureMs, ms: Math.round(performance.now() - t0) };
          } finally {
            /* a canvas in main memory: nothing to release */
          }
        }),
      ),

    hashRegion: (req) => guard(async () => (alive(), invoke<ScanRegionHashReply>('scan_hash_region', { ...req }))),

    click: (hwnd: string, refWidth: number, refHeight: number, x: number, y: number) =>
      guard(async () => (alive(), invoke<{ status: string; lastInput: number }>('scan_click', { hwnd: String(hwnd), refWidth: Number(refWidth), refHeight: Number(refHeight), x: Number(x), y: Number(y) }))),

    drag: (hwnd: string, refWidth: number, refHeight: number, x1: number, y1: number, x2: number, y2: number) =>
      guard(async () =>
        (alive(),
        invoke<{ status: string; lastInput: number }>('scan_drag', {
          hwnd: String(hwnd),
          refWidth: Number(refWidth),
          refHeight: Number(refHeight),
          x1: Number(x1),
          y1: Number(y1),
          x2: Number(x2),
          y2: Number(y2),
        })),
      ),

    /** OCR of a picture the app drew itself (start-up self-test of the bundled engine). */
    selfTest: (dataUrl: string) =>
      guard(() =>
        serialized(async () => {
          alive();
          const prefix = 'data:image/png;base64,';
          if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) throw new Error('Empty test image.');
          // Decoded here: the packaged CSP allows no fetch of data: URLs.
          const bytes = Uint8Array.from(atob(dataUrl.slice(prefix.length)), (c) => c.charCodeAt(0));
          return (await ocr().read(new Blob([bytes], { type: 'image/png' }), 'value')).text;
        }),
      ),

    focusApp: () => desktop.focusApp(),
    restartAsAdmin: () => desktop.restartAsAdmin(),

    dispose: async () => {
      disposed = true;
      await invoke('scan_end').catch(() => undefined);
      await invoke('scan_shutdown').catch(() => undefined);
      await queue.catch(() => undefined);
      const e = engine;
      engine = null;
      await e?.stop();
    },
  };
}
