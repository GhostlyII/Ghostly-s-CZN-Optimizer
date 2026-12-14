/** Zoom presets used by Ctrl + / Ctrl - and the Settings page (a subset of Chromium's steps). */
export const ZOOM_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

export function stepZoom(current: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > current + 1e-6) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 1e-6) ?? ZOOM_STEPS[0];
}

/** Index of the slider step nearest to a zoom (a typed 137% sits at the 125% step instead of the left end). */
export function nearestZoomIndex(z: number): number {
  let best = 0;
  ZOOM_STEPS.forEach((s, i) => { if (Math.abs(s - z) < Math.abs(ZOOM_STEPS[best] - z)) best = i; });
  return best;
}

/** R7: the zoom to go back to if the app closed before "Keep this zoom?" was answered (per PC). */
const ZOOM_PENDING_KEY = 'czno.zoomPending';
export function markZoomPending(before: number): void {
  try { localStorage.setItem(ZOOM_PENDING_KEY, String(before)); } catch { /* not remembered */ }
}
export function clearZoomPending(): void {
  try { localStorage.removeItem(ZOOM_PENDING_KEY); } catch { /* ignore */ }
}
export function takeZoomPending(): number | null {
  try {
    const raw = localStorage.getItem(ZOOM_PENDING_KEY);
    if (raw === null) return null;
    localStorage.removeItem(ZOOM_PENDING_KEY);
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0.5 && v <= 3 ? v : null;
  } catch { return null; }
}
