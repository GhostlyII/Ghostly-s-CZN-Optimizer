import { describe, expect, it } from 'vitest';
import { resizeRgba, resizeWeightCache, type Kernel } from '@/scanner/web/readImage';

/** OCR Fix B (2026-11-21): the resize keeps its filter weights per size; the pixels must stay exactly the same. */

// The resize as it was before the cache (copied from readImage.ts, 2026-11-20), the reference for identical output.
const KERNELS: Record<Kernel, { support: number; f: (x: number) => number }> = {
  lanczos3: { support: 3, f: (x) => (x === 0 ? 1 : Math.abs(x) >= 3 ? 0 : (3 * Math.sin(Math.PI * x) * Math.sin((Math.PI * x) / 3)) / (Math.PI * x * Math.PI * x)) },
  mitchell: {
    support: 2,
    f: (x) => {
      const a = Math.abs(x);
      const B = 1 / 3, C = 1 / 3;
      if (a < 1) return ((12 - 9 * B - 6 * C) * a ** 3 + (-18 + 12 * B + 6 * C) * a ** 2 + (6 - 2 * B)) / 6;
      if (a < 2) return ((-B - 6 * C) * a ** 3 + (6 * B + 30 * C) * a ** 2 + (-12 * B - 48 * C) * a + (8 * B + 24 * C)) / 6;
      return 0;
    },
  },
};
function reference(src: Uint8ClampedArray, w: number, h: number, outW: number, outH: number, kernel: Kernel): Uint8ClampedArray {
  const k = KERNELS[kernel];
  const weights = (inN: number, outN: number) => {
    const scale = outN / inN;
    const stretch = Math.max(1, 1 / scale);
    const support = k.support * stretch;
    const res: { start: number; w: Float64Array }[] = [];
    for (let o = 0; o < outN; o++) {
      const c = (o + 0.5) / scale - 0.5;
      const start = Math.max(0, Math.floor(c - support) + 1);
      const end = Math.min(inN - 1, Math.ceil(c + support) - 1);
      const ws = new Float64Array(Math.max(1, end - start + 1));
      let sum = 0;
      for (let i = start; i <= end; i++) sum += ws[i - start] = k.f((i - c) / stretch);
      if (sum !== 0) for (let i = 0; i < ws.length; i++) ws[i] /= sum;
      res.push({ start, w: ws });
    }
    return res;
  };
  const wx = weights(w, outW);
  const wy = weights(h, outH);
  const mid = new Uint8ClampedArray(outW * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < outW; x++) {
      const { start, w: ws } = wx[x];
      for (let c = 0; c < 4; c++) {
        let v = 0;
        for (let i = 0; i < ws.length; i++) v += src[(y * w + start + i) * 4 + c] * ws[i];
        mid[(y * outW + x) * 4 + c] = v;
      }
    }
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const { start, w: ws } = wy[y];
    for (let x = 0; x < outW; x++)
      for (let c = 0; c < 4; c++) {
        let v = 0;
        for (let i = 0; i < ws.length; i++) v += mid[((start + i) * outW + x) * 4 + c] * ws[i];
        out[(y * outW + x) * 4 + c] = v;
      }
  }
  return out;
}

function noise(w: number, h: number, seed: number): Uint8ClampedArray {
  const a = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  for (let i = 0; i < a.length; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    a[i] = s >>> 24;
  }
  return a;
}

describe('resize filter weights computed once per size', () => {
  // Region sizes as the reader cuts them: 2560 -> 1920/1600/1280 crops scaled back to 2560 size, plus zoomed badges.
  const cases: [number, number, number, number][] = [
    [38, 29, 50, 38], [31, 24, 50, 38], [25, 19, 50, 38], [30, 22, 120, 90], [465, 48, 620, 64], [62, 40, 96, 54], [18, 12, 54, 36], [100, 60, 40, 24],
  ];

  it.each(['lanczos3', 'mitchell'] as Kernel[])('gives exactly the same pixels as before, first and repeated calls (%s)', (kernel) => {
    resizeWeightCache.clear();
    cases.forEach(([w, h, ow, oh], i) => {
      const src = noise(w, h, i + 1);
      const want = reference(src, w, h, ow, oh, kernel);
      expect(Buffer.from(resizeRgba(src, w, h, ow, oh, kernel))).toEqual(Buffer.from(want));
      // Second call uses the kept weights: still identical, also for different pixels of the same size.
      expect(Buffer.from(resizeRgba(src, w, h, ow, oh, kernel))).toEqual(Buffer.from(want));
      const other = noise(w, h, i + 100);
      expect(Buffer.from(resizeRgba(other, w, h, ow, oh, kernel))).toEqual(Buffer.from(reference(other, w, h, ow, oh, kernel)));
    });
    expect(resizeWeightCache.size()).toBeGreaterThan(0);
    expect(resizeWeightCache.size()).toBeLessThanOrEqual(2 * cases.length);
  });

  it('keeps the two kernels apart and stays bounded', () => {
    resizeWeightCache.clear();
    const src = noise(40, 30, 7);
    const a = resizeRgba(src, 40, 30, 50, 38, 'lanczos3');
    const b = resizeRgba(src, 40, 30, 50, 38, 'mitchell');
    expect(Buffer.from(a)).toEqual(Buffer.from(reference(src, 40, 30, 50, 38, 'lanczos3')));
    expect(Buffer.from(b)).toEqual(Buffer.from(reference(src, 40, 30, 50, 38, 'mitchell')));
    for (let n = 0; n < 300; n++) resizeRgba(noise(5, 5, n), 5, 5, 6 + n, 6, 'lanczos3');
    expect(resizeWeightCache.size()).toBeLessThanOrEqual(256);
  });
});
