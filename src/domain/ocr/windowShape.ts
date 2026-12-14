/**
 * Window shape check (the owner, 2026-11-20): the game helpers read and click spots measured on a 2560x1440 (16:9)
 * screen and scale them to the game window's width and height separately. In a window of another shape every
 * spot would land proportionally wrong, so a helper refuses to start there and says why, before any input.
 */

/** The game window's client area, as the window API reports it. */
export interface ClientSize {
  width: number;
  height: number;
}

const TARGET = 16 / 9;
/** How far from 16:9 still counts (the game's borderless and windowed sizes round to whole pixels). */
const TOLERANCE = 0.02;
const MIN_WIDTH = 1280;
const MIN_HEIGHT = 720;

/** What is wrong with the window's shape, as a sentence for the person, or null when it is usable. */
export function windowShapeProblem(client: ClientSize | null | undefined): string | null {
  if (!client || !(client.width > 0) || !(client.height > 0)) {
    return 'Could not read the size of the game window, so nothing was clicked. Make sure the game is not minimized, then try again.';
  }
  const { width, height } = client;
  const ratio = width / height;
  if (Math.abs(ratio - TARGET) / TARGET > TOLERANCE) {
    const known = ratio > TARGET ? 'wider' : 'taller';
    return `Your game window is ${width}x${height}, which is ${known} than 16:9. The helpers need a 16:9 window such as 2560x1440, 1920x1080 or 1600x900. Nothing was clicked.`;
  }
  if (width < MIN_WIDTH || height < MIN_HEIGHT) {
    return `Your game window is ${width}x${height}, which is too small to read reliably. Make it at least ${MIN_WIDTH}x${MIN_HEIGHT} (16:9). Nothing was clicked.`;
  }
  return null;
}
