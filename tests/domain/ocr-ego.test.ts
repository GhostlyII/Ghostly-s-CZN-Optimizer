import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EGO, REF_W, detailsRequest, readEgoLevel, selectedPortraitY } from '@/domain/ocr/characterScreens';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import { runReader } from '../helpers/ocrRunner';
import { readPng } from '../helpers/png';
import { screenshotsDir, shot } from '../helpers/screenshots';

/** A reply built from a saved capture: the probe colours at the capture's own scale (probes are in 2560x1440 units). */
function replyFrom(n: number): ScreenReadReply | null {
  if (!screenshotsDir) return null;
  const file = join(screenshotsDir, shot(n));
  if (!existsSync(file)) return null;
  const png = readPng(file);
  const k = png.width / REF_W;
  const colors: Record<string, [number, number, number]> = {};
  EGO.pillProbes.forEach((p, i) => (colors[`egoPill${i}`] = png.rgb(Math.round(p.x * k), Math.round(p.y * k))));
  EGO.starProbes.forEach((p, i) => (colors[`egoStar${i}`] = png.rgb(Math.round(p.x * k), Math.round(p.y * k))));
  return { width: png.width, height: png.height, texts: { title: 'Details' }, colors } as ScreenReadReply;
}

describe('Ego Manifestation level from the gold stars (live captures 2026-11-21, 1280x720)', () => {
  it.each([
    [338, 1, 'Rin E1'],
    [339, 6, 'Rossweisse E6'],
    [340, 0, 'Olga E0'],
  ])('capture %i reads E%i (%s)', (n, level) => {
    const r = replyFrom(n);
    if (!r) return; // private fixtures are not in every checkout
    expect(readEgoLevel(r)).toBe(level);
  });

  it('is unknown on the other tabs (Cards 336, Potential 337): the tab pill is not dark', () => {
    for (const n of [336, 337]) {
      const r = replyFrom(n);
      if (r) expect(readEgoLevel(r), String(n)).toBeNull();
    }
  });
});

describe('readEgoLevel decisions (no fixtures needed)', () => {
  const GOLD: [number, number, number] = [247, 221, 44];
  const PALE: [number, number, number] = [247, 240, 175];
  const GREY: [number, number, number] = [182, 183, 185];
  const build = (stars: [number, number, number][], pill: [number, number, number] = [51, 51, 51], title = 'Details'): ScreenReadReply => {
    const colors: Record<string, [number, number, number]> = {};
    EGO.pillProbes.forEach((_, i) => (colors[`egoPill${i}`] = pill));
    stars.forEach((c, i) => (colors[`egoStar${i}`] = c));
    return { width: 2560, height: 1440, texts: { title }, colors } as ScreenReadReply;
  };

  it('counts gold stars, pale gold included', () => {
    expect(readEgoLevel(build([GOLD, PALE, GOLD, GREY, GREY, GREY]))).toBe(3);
    expect(readEgoLevel(build([GREY, GREY, GREY, GREY, GREY, GREY]))).toBe(0);
    expect(readEgoLevel(build([GOLD, GOLD, GOLD, GOLD, GOLD, PALE]))).toBe(6);
  });

  it('never guesses: a gold star after a grey one, an in-between colour, a missing probe, the wrong tab or title', () => {
    expect(readEgoLevel(build([GOLD, GREY, GOLD, GREY, GREY, GREY]))).toBeNull();
    expect(readEgoLevel(build([GOLD, [200, 185, 170], GREY, GREY, GREY, GREY]))).toBeNull();
    expect(readEgoLevel(build([GOLD, GREY, GREY, GREY, GREY]))).toBeNull();
    expect(readEgoLevel(build([GOLD, GREY, GREY, GREY, GREY, GREY], [226, 232, 237]))).toBeNull();
    expect(readEgoLevel(build([GOLD, GREY, GREY, GREY, GREY, GREY], [51, 51, 51], 'Memory Fragments'))).toBeNull();
  });
});

// Real 2491x1401 captures (2026-11-22): the selected-portrait brackets measure 135-140 reference px apart there (the bracket marks are 1-2 px thick),
// so the left column's selected portrait was not found after the first character and the full pass stopped.
describe('selected portrait at 2491x1401 (fixtures 402-406)', () => {
  it('is found for the first five characters, one pitch (168) apart', () => {
    const dir = screenshotsDir;
    const files = [402, 403, 404, 405, 406].map(shot);
    if (!dir || files.some((f) => !existsSync(join(dir, f)))) return;
    const r = runReader(detailsRequest(), files.map((f) => join(dir, f)));
    files.forEach((f, i) => {
      const y = selectedPortraitY(r[f]);
      expect(y, f).not.toBeNull();
      expect(Math.abs((y as number) - (216 + 168 * i)), f).toBeLessThan(10);
    });
  }, 300000);
});
