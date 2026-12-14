import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { CLASS_ICON_GRIDS, DETAILS, detailsRequest, nameTwinClasses, readClassIcon, readStatsTab } from '@/domain/ocr/characterScreens';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import { readPng } from '../helpers/png';
import { screenshotsDir, shot } from '../helpers/screenshots';

const gd = bundledGameData();

/** A gray bitmap whose 6x6 cells have the given bright shares (dark 50 = icon square, 230 = glyph). */
function bitmapFromGrid(grid: number[], size: number) {
  const px = new Uint8Array(size * size).fill(50);
  for (let gy = 0; gy < 6; gy++)
    for (let gx = 0; gx < 6; gx++) {
      const cells: number[] = [];
      for (let y = Math.floor((gy * size) / 6); y < Math.floor(((gy + 1) * size) / 6); y++) for (let x = Math.floor((gx * size) / 6); x < Math.floor(((gx + 1) * size) / 6); x++) cells.push(y * size + x);
      cells.slice(0, Math.round(grid[gy * 6 + gx] * cells.length)).forEach((i) => (px[i] = 230));
    }
  return { width: size, height: size, data: btoa(String.fromCharCode(...px)) };
}

function reply(name: string, icon?: { width: number; height: number; data: string }): ScreenReadReply {
  return { texts: { name, level: 'Lv. 60/60' }, colors: {}, bitmaps: icon ? { classIcon: icon } : {} } as unknown as ScreenReadReply;
}

describe('Fei/Rei second signal: the class icon on the Stats tab (item 11)', () => {
  it('only Fei and Rei need it today (names one letter apart, different classes)', () => {
    const twins = gd.characters.filter((c) => nameTwinClasses(gd, c.id)).map((c) => c.id).sort();
    expect(twins).toEqual(['fei', 'rei']);
    // Every class a twin can have has an icon signature (a new pair with a new class fails here first).
    for (const id of twins) expect(CLASS_ICON_GRIDS[gd.characterById[id].class]).toBeDefined();
  });

  it('the Stats-tab request reads the icon square', () => {
    expect(detailsRequest().bitmaps).toContainEqual({ key: 'classIcon', rect: DETAILS.classIcon });
  });

  it.each([48, 30])('reads Ranger and Controller icons (%i px)', (size) => {
    expect(readClassIcon(reply('', bitmapFromGrid(CLASS_ICON_GRIDS.ranger!, size)))).toBe('ranger');
    expect(readClassIcon(reply('', bitmapFromGrid(CLASS_ICON_GRIDS.controller!, size)))).toBe('controller');
    expect(readClassIcon(reply('', bitmapFromGrid(new Array(36).fill(0), size)))).toBeNull(); // empty square
    expect(readClassIcon(reply('', bitmapFromGrid(new Array(36).fill(1), size)))).toBeNull(); // light background, no icon
  });

  it('accepts Fei or Rei only when the icon agrees, and never swaps one for the other', () => {
    const ranger = bitmapFromGrid(CLASS_ICON_GRIDS.ranger!, 48);
    const controller = bitmapFromGrid(CLASS_ICON_GRIDS.controller!, 48);
    expect(readStatsTab(gd, reply('Fei', ranger)).characterId).toBe('fei');
    expect(readStatsTab(gd, reply('Rei', controller)).characterId).toBe('rei');
    const misread = readStatsTab(gd, reply('Rei', ranger)); // Fei's screen read as "Rei"
    expect(misread.characterId).toBeNull();
    expect(misread.problems.join(' ')).toMatch(/shows a ranger, not a controller.*did not guess/);
    const noIcon = readStatsTab(gd, reply('Fei'));
    expect(noIcon.characterId).toBeNull();
    expect(noIcon.problems.join(' ')).toMatch(/could not be confirmed/);
  });

  it('other names are read as before (no icon needed)', () => {
    expect(readStatsTab(gd, reply('Rin')).characterId).toBe('rin');
    expect(readStatsTab(gd, reply('Nia')).characterId).toBe('nia');
    expect(readStatsTab(gd, reply('Nika')).characterId).toBeNull();
  });
});

/**
 * The same check on the owner's saved screenshots (opt-in like the other screen tests: CZNO_SCREENSHOTS_DIR or
 * `npm run test:screens`). The icon is cropped and turned gray exactly like the reader does (readImage.ts)
 * at the screenshot's own size; no app or reader is started.
 */
const dir = screenshotsDir;
function iconBitmap(file: string) {
  const png = readPng(file);
  const sx = png.width / 2560, sy = png.height / 1440;
  const r = DETAILS.classIcon;
  const x0 = Math.round(r.left * sx), y0 = Math.round(r.top * sy), w = Math.max(1, Math.round(r.width * sx)), h = Math.max(1, Math.round(r.height * sy));
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [R, G, B] = png.rgb(x0 + x, y0 + y);
      px[y * w + x] = Math.round(0.114 * B + 0.587 * G + 0.299 * R);
    }
  return { width: w, height: h, data: Buffer.from(px).toString('base64') };
}
const hasShots = !!dir && existsSync(dir) && [186, 187].every((n) => readdirSync(dir).some((f) => f.startsWith(`${n}_`)));

describe.skipIf(!hasShots)('class icon on saved Stats-tab screenshots', () => {
  it.each([
    [186, 'Fei', 'ranger', 'fei'],
    [187, 'Rei', 'controller', 'rei'],
    [152, 'Beryl', 'ranger', 'beryl'], // 1600x900
    [44, 'Rin', null, 'rin'], // Striker: no twin, so its icon is not needed (it reads as striker)
  ] as const)('screenshot %i (%s)', (n, name, cls, id) => {
    const file = join(dir!, shot(n));
    if (!existsSync(file)) return;
    const icon = iconBitmap(file);
    if (cls) expect(readClassIcon(reply(name, icon))).toBe(cls);
    expect(readStatsTab(gd, reply(name, icon)).characterId).toBe(id);
    // The misread the guard exists for: this screen with the other twin's name is refused.
    if (name === 'Fei') expect(readStatsTab(gd, reply('Rei', icon)).characterId).toBeNull();
    if (name === 'Rei') expect(readStatsTab(gd, reply('Fei', icon)).characterId).toBeNull();
  });
});
