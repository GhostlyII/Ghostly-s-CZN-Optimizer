import { readdirSync } from 'node:fs';

/**
 * The owner's game screenshots for the opt-in reader tests. `npm run test:screens` points this at
 * the project's `my-data/screenshots` folder; any other folder works through CZNO_SCREENSHOTS_DIR.
 */
export const screenshotsDir: string | undefined = process.env.CZNO_SCREENSHOTS_DIR;

/**
 * File name of screenshot number `n`. Saved screenshots are named `NNN_<what it shows>.png`
 * (e.g. `044_game_route-04_rin_details-stats-tab.png`); a folder with plain `44.png` names works too.
 */
export function shot(n: number): string {
  const prefix = `${String(n).padStart(3, '0')}_`;
  const named = screenshotsDir ? readdirSync(screenshotsDir).find((f) => f.startsWith(prefix)) : undefined;
  return named ?? `${n}.png`;
}
