/**
 * Reads the slot numeral (I-VI) from the round badge on a fragment picture.
 *
 * Text recognition misreads these small serif numerals ("IV" as "V"), so this looks at the pixels
 * instead. Inside the light disc, the glyph is dark: an "I" is a vertical stem that is dark over the
 * whole middle of the glyph, while a "V" is two slanted arms that never fill a column. Counting stems
 * and checking for arm pixels to the left or right of them gives the numeral.
 */

export interface GrayImage {
  width: number;
  height: number;
  /** One byte per pixel, 0 = black. */
  data: Uint8Array;
}

export function decodeGray(b: { width: number; height: number; data: string }): GrayImage | null {
  try {
    const bin = atob(b.data);
    if (bin.length !== b.width * b.height) return null;
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    return { width: b.width, height: b.height, data };
  } catch {
    return null;
  }
}

const LIGHT = 185;
const DARK = 150;

export function readRomanNumeral(img: GrayImage): 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | null {
  const { width: W, height: H, data } = img;
  if (W < 10 || H < 10 || data.length !== W * H) return null;
  const at = (x: number, y: number) => data[y * W + x];

  // Only dark pixels with the light disc on all four sides count (the background around the disc can be dark too).
  const rowFirst = new Array<number>(H).fill(W);
  const rowLast = new Array<number>(H).fill(-1);
  const colFirst = new Array<number>(W).fill(H);
  const colLast = new Array<number>(W).fill(-1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (at(x, y) < LIGHT) continue;
      if (x < rowFirst[y]) rowFirst[y] = x;
      rowLast[y] = x;
      if (y < colFirst[x]) colFirst[x] = y;
      colLast[x] = y;
    }
  }
  const glyph = (x: number, y: number) => at(x, y) < DARK && x > rowFirst[y] && x < rowLast[y] && y > colFirst[x] && y < colLast[x];

  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!glyph(x, y)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const gh = y1 - y0 + 1;
  if (x1 < 0 || gh < 8) return null;

  // Middle band of the glyph (serifs live above and below it).
  const b0 = y0 + Math.round(gh * 0.2);
  const b1 = y0 + Math.round(gh * 0.8);
  const band = b1 - b0 + 1;
  const fill: number[] = [];
  for (let x = x0; x <= x1; x++) {
    let n = 0;
    for (let y = b0; y <= b1; y++) if (glyph(x, y)) n++;
    fill.push(n / band);
  }

  // Stems: runs of columns that are dark over (almost) the whole band.
  const stems: [number, number][] = [];
  for (let i = 0; i < fill.length; i++) {
    if (fill[i] < 0.85) continue;
    const start = i;
    while (i + 1 < fill.length && fill[i + 1] >= 0.85) i++;
    stems.push([start, i]);
  }
  if (stems.length > 3) return null;

  // Arm pixels: dark band pixels clear of every stem (a small margin covers anti-aliased stem edges).
  const margin = Math.max(2, Math.round(gh * 0.06));
  let armPixels = 0;
  let armX = 0;
  for (let i = 0; i < fill.length; i++) {
    if (stems.some(([a, b]) => i >= a - margin && i <= b + margin)) continue;
    const n = Math.round(fill[i] * band);
    armPixels += n;
    armX += n * i;
  }
  const hasV = armPixels >= band * 0.6;
  if (!hasV) {
    if (stems.length === 0) return null;
    return (['I', 'II', 'III'] as const)[stems.length - 1];
  }
  if (stems.length === 0) return 'V';
  if (stems.length > 1) return null; // "IIV"/"VII" are not slot numerals
  const vCentre = armX / armPixels;
  const stemCentre = (stems[0][0] + stems[0][1]) / 2;
  return vCentre > stemCentre ? 'IV' : 'VI';
}
