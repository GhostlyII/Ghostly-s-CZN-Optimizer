import { describe, expect, it } from 'vitest';
import { decodeGray, readRomanNumeral, type GrayImage } from '@/domain/ocr/numeral';

/** Draws a badge like the game's: dark background, light disc, dark serif numeral. */
function badge(numeral: string, opts: { size?: number; background?: number } = {}): GrayImage {
  const S = opts.size ?? 144;
  const data = new Uint8Array(S * S).fill(opts.background ?? 80);
  const set = (x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < S && y < S) data[Math.round(y) * S + Math.round(x)] = v;
  };
  const c = S / 2;
  const r = S * 0.42;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if ((x - c) ** 2 + (y - c) ** 2 <= r * r) set(x, y, 225);
  const top = S * 0.3;
  const bottom = S * 0.7;
  const h = bottom - top;
  const stroke = Math.max(2, Math.round(h * 0.09));
  const stemW = Math.round(h * 0.28); // advance of one "I"
  const vW = Math.round(h * 0.62); // width of a "V"
  const total = [...numeral].reduce((a, ch) => a + (ch === 'I' ? stemW : vW), 0);
  let x = c - total / 2;
  for (const ch of numeral) {
    if (ch === 'I') {
      const sx = x + stemW / 2 - stroke / 2;
      for (let yy = top; yy <= bottom; yy++) for (let k = 0; k < stroke; k++) set(sx + k, yy, 90);
      for (let k = -stroke; k < stroke * 2; k++) {
        set(sx + k, top, 90); // serifs
        set(sx + k, bottom, 90);
      }
      x += stemW;
    } else {
      // Two arms meeting at the bottom centre.
      for (let yy = top; yy <= bottom; yy++) {
        const t = (yy - top) / h;
        const left = x + t * (vW / 2 - stroke / 2);
        const right = x + vW - stroke - t * (vW / 2 - stroke / 2);
        for (let k = 0; k < stroke; k++) {
          set(left + k, yy, 90);
          set(right + k, yy, 90);
        }
      }
      x += vW;
    }
  }
  return { width: S, height: S, data };
}

describe('slot numeral badge', () => {
  it.each(['I', 'II', 'III', 'IV', 'V', 'VI'])('reads %s', (n) => {
    expect(readRomanNumeral(badge(n))).toBe(n);
    expect(readRomanNumeral(badge(n, { size: 96, background: 140 }))).toBe(n);
  });

  it('returns nothing for an empty disc or a blank picture', () => {
    expect(readRomanNumeral(badge(''))).toBeNull();
    expect(readRomanNumeral({ width: 50, height: 50, data: new Uint8Array(2500).fill(240) })).toBeNull();
  });

  it('decodes the reader’s base64 grayscale bitmaps', () => {
    const img = badge('IV');
    const b64 = Buffer.from(img.data).toString('base64');
    const back = decodeGray({ width: img.width, height: img.height, data: b64 });
    expect(back && readRomanNumeral(back)).toBe('IV');
    expect(decodeGray({ width: 3, height: 3, data: 'AAAA' })).toBeNull();
  });
});
