import type { GrayImage } from './numeral';

/**
 * Second signal for the set on the Upgrade screen: the round piece picture (Phase 5, 2026-11-22).
 *
 * Rules (never relaxed): the picture never overrides a clean text read; it is used when the text could not name
 * the set, or as an agreement check; text and picture that disagree leave the set unknown (a problem is reported),
 * never a guess; a weak or ambiguous picture match says nothing.
 *
 * The screen reader only returns grayscale crops, so the descriptor is grayscale: a SIZE x SIZE luma thumbnail of
 * each of the 22 sets x 6 slots plus its alpha (data/game/piece-icons.json, built by
 * scripts/data-extraction/build_piece_icons.py from public/game/pieces). A crop is shrunk to the same size and compared by
 * weighted correlation over the piece's own pixels only (alpha), so the background behind the icon on screen and
 * the overall brightness/contrast do not matter; small shifts and scale changes are tried.
 *
 * STATUS: not wired into the reader. No real Upgrade-screen capture was available to measure the icon's crop
 * rectangle or the real accuracy; see the Phase 5 notes.
 */

/** Only pixels that are surely the piece count: edge pixels are mixed with the background on screen. */
const SOLID = 0.9;

export interface PieceIconFile {
  size: number;
  /** setId -> slotId -> base64 of size*size luma bytes followed by size*size alpha bytes. */
  icons: Record<string, Record<string, string>>;
}

interface Ref {
  setId: string;
  slotId: string;
  gray: Uint8Array;
  alpha: Uint8Array;
  /** Indices of the pixels that are surely the piece. */
  solid: Uint16Array;
}

export interface PieceIconSet {
  size: number;
  refs: Ref[];
}

export function loadPieceIcons(file: PieceIconFile): PieceIconSet {
  const n = file.size * file.size;
  const refs: Ref[] = [];
  for (const [setId, slots] of Object.entries(file.icons)) {
    for (const [slotId, b64] of Object.entries(slots)) {
      const bin = atob(b64);
      if (bin.length !== n * 2) continue;
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const alpha = bytes.subarray(n);
      const solid: number[] = [];
      for (let i = 0; i < n; i++) if (alpha[i] >= SOLID * 255) solid.push(i);
      refs.push({ setId, slotId, gray: bytes.subarray(0, n), alpha, solid: Uint16Array.from(solid) });
    }
  }
  return { size: file.size, refs };
}

/** Area-average shrink (or bilinear grow) of a crop to size x size. */
export function resampleGray(img: GrayImage, size: number): Float32Array {
  const { width: W, height: H, data } = img;
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const y0 = (y * H) / size;
    const y1 = ((y + 1) * H) / size;
    for (let x = 0; x < size; x++) {
      const x0 = (x * W) / size;
      const x1 = ((x + 1) * W) / size;
      let sum = 0;
      let wsum = 0;
      for (let sy = Math.floor(y0); sy < Math.min(H, Math.ceil(y1)); sy++) {
        const wy = Math.min(sy + 1, y1) - Math.max(sy, y0);
        for (let sx = Math.floor(x0); sx < Math.min(W, Math.ceil(x1)); sx++) {
          const w = wy * (Math.min(sx + 1, x1) - Math.max(sx, x0));
          sum += w * data[sy * W + sx];
          wsum += w;
        }
      }
      out[y * size + x] = wsum > 0 ? sum / wsum : 0;
    }
  }
  return out;
}

const SCALES = [0.92, 0.96, 1, 1.04, 1.08];
const SHIFTS = [-2, -1, 0, 1, 2];
/** Fewest solid piece pixels (of at most 1024) a comparison needs; the sparsest piece has 42 solid pixels. */
const MIN_COVER = 30;

/** Pearson correlation of the crop with the reference's solid pixels placed at a scale and shift; null when too few of them land inside the crop. */
function correlate(crop: Float32Array, ref: Ref, size: number, scale: number, dx: number, dy: number): number | null {
  const c = (size - 1) / 2;
  const solid = ref.solid;
  let n = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let j = 0; j < solid.length; j++) {
    const i = solid[j];
    const ry = (i / size) | 0;
    const rx = i - ry * size;
    const x = Math.round((rx - c) * scale + c + dx);
    const y = Math.round((ry - c) * scale + c + dy);
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const a = crop[y * size + x];
    const b = ref.gray[i];
    n++;
    sa += a;
    sb += b;
    saa += a * a;
    sbb += b * b;
    sab += a * b;
  }
  if (n < MIN_COVER) return null;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  if (va < 1e-6 || vb < 1e-6) return null;
  return (sab - (sa * sb) / n) / Math.sqrt(va * vb);
}

export interface IconCandidate {
  setId: string;
  slotId: string;
  score: number;
}

/** Every candidate's best correlation, best first. `slotId` limits it to one slot (the numeral and main stat usually give it). */
export function rankPieceIcon(set: PieceIconSet, crop: GrayImage, slotId?: string | null): IconCandidate[] {
  if (crop.width < 8 || crop.height < 8 || crop.data.length !== crop.width * crop.height) return [];
  const small = resampleGray(crop, set.size);
  const out: IconCandidate[] = [];
  for (const ref of set.refs) {
    if (slotId && ref.slotId !== slotId) continue;
    let best = -1;
    for (const s of SCALES) {
      for (const dy of SHIFTS) {
        for (const dx of SHIFTS) {
          const r = correlate(small, ref, set.size, s, dx, dy);
          if (r !== null && r > best) best = r;
        }
      }
    }
    out.push({ setId: ref.setId, slotId: ref.slotId, score: best });
  }
  return out.sort((a, b) => b.score - a.score);
}

export interface PieceIconRead {
  setId: string;
  slotId: string;
  score: number;
  /** Best score minus the best score of a different set. */
  margin: number;
}

/** Thresholds are set from the synthetic tests only (no real capture measured yet); keep them strict. */
export const ICON_MIN_SCORE = 0.7;
export const ICON_MIN_MARGIN = 0.12;

/** The set the picture names (pass the slot: the numeral and main stat give it; unslotted matching was measured to be less safe), or null when the match is weak or another set is nearly as good. */
export function readPieceIcon(set: PieceIconSet, crop: GrayImage, slotId: string | null, minScore = ICON_MIN_SCORE, minMargin = ICON_MIN_MARGIN): PieceIconRead | null {
  const ranked = rankPieceIcon(set, crop, slotId);
  if (ranked.length === 0) return null;
  const best = ranked[0];
  const other = ranked.find((r) => r.setId !== best.setId);
  const margin = best.score - (other ? other.score : 0);
  if (best.score < minScore || margin < minMargin) return null;
  return { setId: best.setId, slotId: best.slotId, score: best.score, margin };
}

export interface SetDecision {
  setId: string | null;
  /** Set when the text was empty and the picture named the set. */
  correction?: string;
  /** Set when text and picture disagree. */
  problem?: string;
}

/**
 * Combines the text read (a set id, or null when the text could not name one) with the picture read.
 * A clean text read is kept as it is (the picture can only add a disagreement problem, which makes the set unknown).
 */
export function decideSetWithIcon(textSetId: string | null, icon: Pick<PieceIconRead, 'setId'> | null, label: (id: string) => string = (id) => id): SetDecision {
  if (!icon) return { setId: textSetId };
  if (!textSetId) return { setId: icon.setId, correction: `Set: the title could not be read, used the piece picture (${label(icon.setId)}).` };
  if (textSetId === icon.setId) return { setId: textSetId };
  return { setId: null, problem: `The title reads ${label(textSetId)} but the piece picture looks like ${label(icon.setId)}, so I did not pick a set.` };
}
