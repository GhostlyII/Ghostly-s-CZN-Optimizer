/**
 * The screen reader's image side for a WebView (Tauri): the same work as `ScreenReader.readFromImage`
 * in electron/screenReader.ts, with OffscreenCanvas instead of Electron's nativeImage and the browser
 * build of tesseract.js instead of Node worker threads. Same requests, same replies, same OCR settings
 * (engine, page-segmentation modes, whitelists, zooms, fallback rule), so src/domain/ocr reads the
 * replies unchanged.
 *
 * Runs in a page or a Web Worker (OffscreenCanvas + createImageBitmap). Spike code for the Tauri
 * feasibility step (REVIEW-012); nothing in the Electron app uses it.
 */
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';

export type RegionMode = 'text' | 'value' | 'numeral' | 'level';
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface RegionRequest {
  key: string;
  rect: Rect;
  mode: RegionMode;
  fallback?: Rect;
  /** Optional zoom for this region instead of its mode's (1 to 4): lets one number be read a second time at another scale. */
  zoom?: number;
}
export interface ReadImageRequest {
  refWidth: number;
  refHeight: number;
  regions: RegionRequest[];
  probes: { key: string; x: number; y: number }[];
  bitmaps?: { key: string; rect: Rect; zoom?: number }[];
  snapshot?: Rect;
}
export interface GrayBitmap {
  width: number;
  height: number;
  data: string;
}
export interface ReadResult {
  width: number;
  height: number;
  texts: Record<string, string>;
  confidence: Record<string, number>;
  colors: Record<string, [number, number, number]>;
  bitmaps: Record<string, GrayBitmap>;
  snapshot?: string;
  ms: number;
  /** Time spent in text reading, and the slowest region (for finding slow reads in the error log). */
  ocrMs?: number;
  /** Time spent cutting the regions out of the picture (and encoding them), apart from the text reading. */
  cropMs?: number;
  slowest?: { key: string; mode: string; ms: number };
}

const MODE_PARAMS: Record<RegionMode | 'fallback', { psm: PSM; whitelist: string }> = {
  text: { psm: PSM.SINGLE_LINE, whitelist: '' },
  value: { psm: PSM.SINGLE_LINE, whitelist: '0123456789.+%' },
  fallback: { psm: PSM.SINGLE_WORD, whitelist: '0123456789.+%' },
  numeral: { psm: PSM.SINGLE_WORD, whitelist: 'IV' },
  level: { psm: PSM.SINGLE_WORD, whitelist: '+0123456789' },
};

/** Where the bundled OCR files are served from (all local: no download, as in the Electron app). */
export interface OcrAssets {
  /** tesseract.js `worker.min.js`. */
  workerPath: string;
  /** The tesseract.js-core build, or a folder of builds to pick from (the app ships only the relaxed-SIMD LSTM build, as Node picks). */
  corePath: string;
  /** Folder with `eng.traineddata.gz` (4.0.0 best_int, the same model as the Electron app). */
  langPath: string;
}

/**
 * How many OCR workers the app starts: two on a PC with 6 or more logical processors, else one (2026-11-21, OCR Fix A).
 * Two workers read identically (tests/scanner/ocrWorkers.test.ts) and were 23-45% faster per read (median, alternating
 * 1-vs-2 runs on a quiet PC: mean of medians 235 to 153 ms).
 */
export function defaultOcrWorkers(): number {
  const n = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0;
  return n >= 6 ? 2 : 1;
}

/**
 * The browser OCR engine: a small pool of tesseract workers (one by default), settings switched per mode as rarely
 * as possible. Every worker has the same engine, model and settings, so a region reads the same text whichever
 * worker takes it (checked on the fixtures: tests/scanner/ocrWorkers.test.ts). Each worker handles one read at a
 * time; a read goes to the worker with the fewest waiting, preferring one already in the right mode.
 */
export class BrowserOcr {
  private readonly slots: { worker: Promise<Worker> | null; current: string; queue: Promise<unknown>; pending: number }[];
  constructor(private readonly assets: OcrAssets, workers = 1) {
    this.slots = Array.from({ length: Math.max(1, Math.min(4, Math.floor(workers) || 1)) }, () => ({ worker: null, current: '', queue: Promise.resolve(), pending: 0 }));
  }

  get workerCount(): number {
    return this.slots.length;
  }

  private get(i: number): Promise<Worker> {
    const slot = this.slots[i];
    if (!slot.worker) {
      slot.worker = createWorker('eng', OEM.LSTM_ONLY, {
        ...this.assets,
        workerBlobURL: false,
        gzip: true,
        cacheMethod: 'none',
        errorHandler: () => undefined,
      });
      slot.current = '';
    }
    return slot.worker;
  }

  /** Start every engine now (so the first read is not slowed by start-up). */
  async warm(): Promise<void> {
    await Promise.all(this.slots.map((_, i) => this.get(i)));
  }

  private pick(mode: string): number {
    let best = 0;
    for (let i = 1; i < this.slots.length; i++) {
      const a = this.slots[i];
      const b = this.slots[best];
      if (a.pending < b.pending || (a.pending === b.pending && a.current === mode && b.current !== mode)) best = i;
    }
    return best;
  }

  read(png: Blob, mode: RegionMode | 'fallback'): Promise<{ text: string; confidence: number }> {
    const i = this.pick(mode);
    const slot = this.slots[i];
    const run = async () => {
      const w = await this.get(i);
      if (slot.current !== mode) {
        const p = MODE_PARAMS[mode];
        await w.setParameters({ tessedit_pageseg_mode: p.psm, tessedit_char_whitelist: p.whitelist });
        slot.current = mode;
      }
      const { data } = await w.recognize(png);
      return { text: data.text.replace(/\s+/g, ' ').trim(), confidence: data.confidence };
    };
    slot.pending++;
    const result = slot.queue.then(run, run);
    slot.queue = result.then(() => undefined, () => undefined).finally(() => void slot.pending--);
    return result;
  }

  async stop(): Promise<void> {
    const ws = this.slots.map((slot) => {
      const w = slot.worker;
      slot.worker = null;
      slot.current = '';
      return w;
    });
    await Promise.all(ws.map(async (w) => { if (w) await (await w).terminate().catch(() => undefined); }));
  }
}

const SCAN_KEY = /^[A-Za-z0-9_.-]{1,40}$/;

function isRect(r: unknown, refW: number, refH: number): r is Rect {
  if (!r || typeof r !== 'object') return false;
  const { left, top, width, height } = r as Record<string, unknown>;
  return [left, top, width, height].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    (left as number) >= 0 && (top as number) >= 0 && (width as number) >= 4 && (height as number) >= 4 &&
    (left as number) + (width as number) <= refW && (top as number) + (height as number) <= refH;
}

export type Kernel = 'lanczos3' | 'mitchell';

const KERNELS: Record<Kernel, { support: number; f: (x: number) => number }> = {
  lanczos3: {
    support: 3,
    f: (x) => {
      if (x === 0) return 1;
      if (Math.abs(x) >= 3) return 0;
      const px = Math.PI * x;
      return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px);
    },
  },
  // Mitchell-Netravali (B = C = 1/3).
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

/** Resampling used for every scaled crop; Lanczos 3 is what Electron's nativeImage "best" resize uses. */
export const resampling: { kernel: Kernel } = { kernel: 'lanczos3' };

/**
 * Separable convolution resize of RGBA pixels (horizontal pass, rounded to bytes, then vertical), the
 * way Skia's ImageOperations resizes: source centre = (dest + 0.5) / scale - 0.5, the filter widened
 * when shrinking, weights normalised.
 */
type Weights = { start: number; w: Float64Array }[];
/**
 * Filter weights per (kernel, input size, output size), computed once (2026-11-21, OCR Fix B): a read cuts the same regions
 * at the same sizes every time, so the weights repeat. They depend on nothing else, so the output is identical. Bounded.
 */
const weightCache = new Map<string, Weights>();
const WEIGHT_CACHE_MAX = 256;
/** For tests: how many weight tables are kept, and a way to empty the cache. */
export const resizeWeightCache = { size: () => weightCache.size, clear: () => weightCache.clear() };

export function resizeRgba(src: Uint8ClampedArray, w: number, h: number, outW: number, outH: number, kernel: Kernel = resampling.kernel): Uint8ClampedArray<ArrayBuffer> {
  const k = KERNELS[kernel];
  const weights = (inN: number, outN: number): Weights => {
    const key = `${kernel}:${inN}:${outN}`;
    const hit = weightCache.get(key);
    if (hit) return hit;
    const res = computeWeights(inN, outN);
    if (weightCache.size >= WEIGHT_CACHE_MAX) weightCache.clear();
    weightCache.set(key, res);
    return res;
  };
  const computeWeights = (inN: number, outN: number): Weights => {
    const scale = outN / inN;
    const stretch = Math.max(1, 1 / scale);
    const support = k.support * stretch;
    const res: Weights = [];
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
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < ws.length; i++) {
        const p = (y * w + start + i) * 4;
        r += src[p] * ws[i];
        g += src[p + 1] * ws[i];
        b += src[p + 2] * ws[i];
        a += src[p + 3] * ws[i];
      }
      const q = (y * outW + x) * 4;
      mid[q] = r;
      mid[q + 1] = g;
      mid[q + 2] = b;
      mid[q + 3] = a;
    }
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const { start, w: ws } = wy[y];
    for (let x = 0; x < outW; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < ws.length; i++) {
        const p = ((start + i) * outW + x) * 4;
        r += mid[p] * ws[i];
        g += mid[p + 1] * ws[i];
        b += mid[p + 2] * ws[i];
        a += mid[p + 3] * ws[i];
      }
      const q = (y * outW + x) * 4;
      out[q] = r;
      out[q + 1] = g;
      out[q + 2] = b;
      out[q + 3] = a;
    }
  }
  return out;
}

/** A crop of the source picture (exact pixels), optionally resized like Electron's "best" resize. */
/**
 * An uncompressed 24-bit BMP of the canvas, built in plain code (no browser encoder, so nothing waits on the
 * browser's task queue); the text reader opens BMP the same as PNG and sees the same pixels.
 */
export function encodeBmp(c: OffscreenCanvas): Blob {
  const { width: w, height: h } = c;
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const row = (w * 3 + 3) & ~3;
  const size = 54 + row * h;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  const out = new Uint8Array(buf);
  v.setUint16(0, 0x4d42, true); // "BM"
  v.setUint32(2, size, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, w, true);
  v.setInt32(22, h, true); // bottom-up rows
  v.setUint16(26, 1, true);
  v.setUint16(28, 24, true);
  v.setUint32(34, row * h, true);
  v.setInt32(38, 2835, true);
  v.setInt32(42, 2835, true);
  for (let y = 0; y < h; y++) {
    let o = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      out[o++] = px[i + 2];
      out[o++] = px[i + 1];
      out[o++] = px[i];
    }
  }
  return new Blob([buf], { type: 'image/bmp' });
}

/**
 * Canvases kept in main memory, never on the graphics card (2026-10-25): while the game keeps the card busy,
 * each read-back from a card-backed canvas could wait about a second, and a read of 16 regions took ~17 s
 * (Equip for me's first list reads, the overlay's slowest read).
 */
const CPU_2D = { willReadFrequently: true } as const;

function cropCanvas(src: ImageBitmap | OffscreenCanvas, x: number, y: number, w: number, h: number, outW = w, outH = h): OffscreenCanvas {
  const c = new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  const g = c.getContext('2d', CPU_2D)!;
  g.imageSmoothingEnabled = false;
  g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  if (outW === c.width && outH === c.height) return c;
  const scaled = resizeRgba(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, Math.max(1, outW), Math.max(1, outH));
  const o = new OffscreenCanvas(Math.max(1, outW), Math.max(1, outH));
  o.getContext('2d', CPU_2D)!.putImageData(new ImageData(scaled, o.width, o.height), 0, 0);
  return o;
}

function pixels(c: OffscreenCanvas): Uint8ClampedArray {
  return c.getContext('2d', CPU_2D)!.getImageData(0, 0, c.width, c.height).data;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Read the requested regions from a picture of the game window (a capture, or a saved screenshot). */
export async function readFromImage(img: ImageBitmap | OffscreenCanvas, req: ReadImageRequest, ocr: BrowserOcr): Promise<ReadResult> {
  const t0 = performance.now();
  const refW = Number(req.refWidth);
  const refH = Number(req.refHeight);
  if (!(refW >= 320 && refW <= 10000 && refH >= 200 && refH <= 10000)) throw new Error('Invalid layout size.');
  if (!Array.isArray(req.regions) || req.regions.length > 40 || !Array.isArray(req.probes) || req.probes.length > 40) throw new Error('Too many regions.');
  const width = img.width;
  const height = img.height;
  const sx = width / refW;
  const sy = height / refH;
  const crop = (r: Rect, zoom = 1) => {
    const x = Math.round(r.left * sx);
    const y = Math.round(r.top * sy);
    const w = Math.max(1, Math.round(r.width * sx));
    const h = Math.max(1, Math.round(r.height * sy));
    // OCR always sees text at the size it was tuned for (2560x1440), or larger for small badges.
    return Math.abs(sx * zoom - 1) > 0.02 ? cropCanvas(img, x, y, w, h, Math.round(r.width * zoom), Math.round(r.height * zoom)) : cropCanvas(img, x, y, w, h);
  };
  // Regions go to the text reader as BMP made here, not the browser's convertToBlob: on the first read of a run
  // that took ~0.7 s per region (8.7 s for 13, overlay log 2026-10-26) while the text reading took 0.1 s.
  const png = (c: OffscreenCanvas) => encodeBmp(c);
  const ZOOM: Record<RegionMode, number> = { text: 1, value: 1, numeral: 3, level: 2 };

  const texts: Record<string, string> = {};
  const confidence: Record<string, number> = {};
  const order: RegionMode[] = ['text', 'value', 'numeral', 'level'];
  const regions = req.regions.filter((r) => SCAN_KEY.test(r.key) && order.includes(r.mode) && isRect(r.rect, refW, refH));
  const retry: RegionRequest[] = [];
  let ocrMs = 0;
  let cropMs = 0;
  let slowest: ReadResult['slowest'];
  /** Cuts a region out as a PNG, timed apart from the text reading. */
  const cut = async (r: Rect, zoom?: number) => {
    const t = performance.now();
    const blob = await png(crop(r, zoom));
    cropMs += performance.now() - t;
    return blob;
  };
  const timed = async <T,>(key: string, mode: string, work: () => Promise<T>): Promise<T> => {
    const t = performance.now();
    const out = await work();
    const ms = Math.round(performance.now() - t);
    ocrMs += ms;
    if (!slowest || ms > slowest.ms) slowest = { key, mode, ms };
    return out;
  };
  // Cut each region and hand it to the OCR pool at once (the pool reads in parallel when it has more than one worker),
  // so cutting the next region overlaps with reading the last one. Results are stored by region key, so the order in
  // which workers finish does not matter. ocrMs is the wall time of the reading, apart from the cutting.
  const reads: Promise<void>[] = [];
  const ocrStart = performance.now();
  for (const mode of order) {
    for (const r of regions.filter((x) => x.mode === mode)) {
      const zoom = typeof r.zoom === 'number' && Number.isFinite(r.zoom) ? Math.min(4, Math.max(1, r.zoom)) : ZOOM[mode];
      const blob = await cut(r.rect, zoom);
      reads.push(timed(r.key, mode, () => ocr.read(blob, mode)).then((res) => {
        texts[r.key] = res.text;
        confidence[r.key] = res.confidence;
        if (((mode === 'value' && !/\d/.test(res.text)) || (mode === 'text' && !res.text.trim())) && r.fallback && isRect(r.fallback, refW, refH)) retry.push(r);
      }));
    }
  }
  await Promise.all(reads);
  const retryReads: Promise<void>[] = [];
  // The retries keep the order of the regions (finishing order must not change which crop is read first).
  retry.sort((x, y) => regions.indexOf(x) - regions.indexOf(y));
  for (const r of retry) {
    const blob = await cut(r.fallback!);
    // Empty text labels need another text crop, never the numbers-only value whitelist.
    const mode = r.mode === 'text' ? 'text' : 'fallback';
    retryReads.push(timed(r.key, mode, () => ocr.read(blob, mode)).then((res) => {
      texts[r.key] = res.text;
      confidence[r.key] = res.confidence;
    }));
  }
  await Promise.all(retryReads);
  ocrMs = Math.round(performance.now() - ocrStart - cropMs);

  const colors: Record<string, [number, number, number]> = {};
  for (const p of req.probes) {
    if (!SCAN_KEY.test(p.key) || !(p.x >= 2 && p.y >= 2 && p.x < refW - 2 && p.y < refH - 2)) continue;
    const box = pixels(cropCanvas(img, Math.round(p.x * sx) - 2, Math.round(p.y * sy) - 2, 5, 5));
    let r = 0, g = 0, b = 0;
    const n = box.length / 4;
    for (let i = 0; i < box.length; i += 4) {
      r += box[i];
      g += box[i + 1];
      b += box[i + 2];
    }
    colors[p.key] = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  }

  const bitmaps: Record<string, GrayBitmap> = {};
  for (const bm of (Array.isArray(req.bitmaps) ? req.bitmaps : []).slice(0, 10)) {
    const zoom = Math.min(4, Math.max(1, Number(bm.zoom) || 1));
    if (!SCAN_KEY.test(bm.key) || !isRect(bm.rect, refW, refH) || bm.rect.width * bm.rect.height * zoom * zoom > 200000) continue;
    const c = crop(bm.rect, zoom);
    const rgba = pixels(c);
    const gray = new Uint8Array(c.width * c.height);
    for (let i = 0; i < gray.length; i++) gray[i] = Math.round(0.114 * rgba[i * 4 + 2] + 0.587 * rgba[i * 4 + 1] + 0.299 * rgba[i * 4]);
    bitmaps[bm.key] = { width: c.width, height: c.height, data: toBase64(gray) };
  }

  let snapshot: string | undefined;
  if (req.snapshot && isRect(req.snapshot, refW, refH)) {
    const s = req.snapshot;
    const w = Math.round(s.width * sx);
    const h = Math.round(s.height * sy);
    const outW = Math.min(900, w);
    const small = cropCanvas(img, Math.round(s.left * sx), Math.round(s.top * sy), w, h, outW, Math.round((h * outW) / w));
    const jpeg = new Uint8Array(await (await small.convertToBlob({ type: 'image/jpeg', quality: 0.8 })).arrayBuffer());
    snapshot = `data:image/jpeg;base64,${toBase64(jpeg)}`;
  }
  return { width, height, texts, confidence, colors, bitmaps, snapshot, ms: Math.round(performance.now() - t0), ocrMs, cropMs: Math.round(cropMs), slowest };
}

/**
 * A capture from the Rust side (`scan_capture`): 8-byte header (width, height as little-endian u32)
 * followed by width x height RGBA pixels, row by row from the top.
 */
/** The captured game window as a canvas in main memory (see CPU_2D: never on the graphics card). */
export async function imageFromCapture(bytes: ArrayBuffer): Promise<OffscreenCanvas> {
  const v = new DataView(bytes);
  const width = v.getUint32(0, true);
  const height = v.getUint32(4, true);
  if (!(width > 0 && height > 0) || bytes.byteLength !== 8 + width * height * 4) throw new Error('Bad capture.');
  const c = new OffscreenCanvas(width, height);
  c.getContext('2d', CPU_2D)!.putImageData(new ImageData(new Uint8ClampedArray(bytes, 8), width, height), 0, 0);
  return c;
}
