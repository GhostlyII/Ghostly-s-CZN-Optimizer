/**
 * The app's own outside links (5.0.134, 2026-11-29). The desktop app opens them in the browser (the hosts are on the desktop link allowlist
 * in src-tauri/src/desktop.rs); the browser build opens a new tab.
 */
export const KOFI_URL = 'https://ko-fi.com/O6R62BJC3E';
/** The one official source of the app: its GitHub page (public with the 1.0 release). */
export const OFFICIAL_URL = 'https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer';
export const FEEDBACK_URL = 'https://forms.gle/KbkFSWVoagEbCZoLA';

export function openLink(url: string): void {
  if (window.czno) void window.czno.app.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}
