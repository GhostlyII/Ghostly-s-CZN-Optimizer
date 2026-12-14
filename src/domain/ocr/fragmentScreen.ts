import type { GameData } from '../gameData';
import type { RarityId, SlotId, StatId, Substat } from '../types';
import { maxRollsPerSubstat, mainStatRange, mainStatValueAt, validateFragment, type FragmentDraft, type FragmentValidation } from '../calc/rolls';
import { decodeGray, readRomanNumeral, type GrayImage } from './numeral';
import { decideSetWithIcon, readPieceIcon, type PieceIconSet } from './pieceIcon';

/**
 * Turns what the screen reader saw on a Memory Fragment pop-up into a fragment draft.
 *
 * The OCR engine (electron/screenReader.ts) only returns raw text per screen region; everything
 * that knows about the game lives here so it can be tested without a screen: matching the set,
 * stat names and slot, reading roll counts from the "+N" next to a sub-stat name, and checking
 * every number against the published roll tables. Anything that does not add up is reported in
 * `problems` and the piece is shown for review instead of being trusted.
 */

/** A rectangle in reference-screen pixels (layouts are defined at 2560x1440 and scaled to the capture). */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

export interface FragmentRowLayout {
  label: Rect;
  /** Wide crop for the value: reads multi-character values reliably. */
  value: Rect;
  /** Tight right-aligned crop, used when the wide crop reads nothing (lone short values such as "+5"). */
  valueTight: Rect;
}

export interface FragmentScreenLayout {
  id: 'storage' | 'upgrade';
  refWidth: number;
  refHeight: number;
  /** A pixel inside the rarity badge; the badge colour gives the rarity. */
  rarityProbe: Point;
  title: Rect;
  /** The set name in the panel's "Set Effect" box: the title wraps onto two lines (and is clipped) for long names such as Snowflake of Our First Meeting. */
  setEffect?: Rect;
  /** Where the same box sits one row higher (a +0 piece shows only three sub-stats, so the box moves up). */
  setEffectUp?: Rect;
  /** Slot numeral badge (I-VI) on the fragment picture. */
  numeral: Rect;
  /** "+N" next to "Upgrade". */
  level: Rect;
  /** Main stat first, then up to four sub-stats. */
  rows: FragmentRowLayout[];
  /** Pixels that are part of the pop-up's light panel; checked before the screen is trusted. */
  panelProbes: Point[];
}

/** The storage pop-up also has the ">" arrow to the next fragment. */
export interface StorageScreenLayout extends FragmentScreenLayout {
  /** The ">" arrow that shows the next fragment in storage (click point). */
  nextArrow: Point;
  /** Points on the arrow's white stroke, and one inside the chevron that is not. */
  nextArrowProbes: { stroke: Point[]; inside: Point };
}

const ROW_TOPS = [520, 608, 696, 784, 872];

/** Storage pop-up (Storage > Memory Fragments > click a fragment), measured at 2560x1440 borderless. */
export const STORAGE_LAYOUT: StorageScreenLayout = {
  id: 'storage',
  refWidth: 2560,
  refHeight: 1440,
  rarityProbe: { x: 1100, y: 320 },
  title: { left: 1180, top: 398, width: 1000, height: 64 },
  setEffect: { left: 1140, top: 1046, width: 800, height: 66 },
  setEffectUp: { left: 1140, top: 958, width: 800, height: 66 },
  numeral: { left: 490, top: 495, width: 72, height: 70 },
  level: { left: 760, top: 1052, width: 120, height: 66 },
  rows: ROW_TOPS.map((top) => ({
    label: { left: 1130, top, width: 700, height: 64 },
    value: { left: 1860, top, width: 260, height: 64 },
    valueTight: { left: 1990, top: top + 4, width: 130, height: 56 },
  })),
  nextArrow: { x: 2505, y: 718 },
  nextArrowProbes: {
    stroke: [
      { x: 2486, y: 680 },
      { x: 2521, y: 717 },
      { x: 2486, y: 760 },
    ],
    inside: { x: 2460, y: 717 },
  },
  panelProbes: [
    { x: 1664, y: 358 },
    { x: 1664, y: 1000 },
  ],
};

/**
 * The Upgrade screen (Storage → a fragment → the orange button right of "+N"), measured on the owner's
 * screenshots 171-180 (2026-10-25) at 1600x900 and scaled to the 2560 reference. Same rows as the pop-up:
 * main stat, then up to four sub-stats; at +0 the 4th line reads "Unlock upon upgrading 1". The "+N" badge
 * is missing at +0 (the parser then counts the roll marks). Read only: the app never clicks this screen.
 */
export const UPGRADE_SUB_TOPS = [475, 550, 627, 702];
export const UPGRADE_LAYOUT: FragmentScreenLayout = {
  id: 'upgrade',
  refWidth: 2560,
  refHeight: 1440,
  rarityProbe: { x: 1696, y: 229 },
  title: { left: 1464, top: 277, width: 650, height: 62 },
  numeral: { left: 711, top: 384, width: 72, height: 72 },
  level: { left: 1731, top: 200, width: 96, height: 54 },
  // Label | value split at x 1920 (1200 at 1600x900): the longest label, "Damage over time +1", ends near 1183 and the
  // widest value, "+40.8%", starts near 1225 (the owner's screenshot 185: the split at 1872 cut "+1" into the value).
  rows: [
    { label: { left: 1472, top: 386, width: 448, height: 66 }, value: { left: 1925, top: 386, width: 175, height: 66 }, valueTight: { left: 1980, top: 390, width: 120, height: 58 } },
    ...UPGRADE_SUB_TOPS.map((top) => ({
      label: { left: 1512, top, width: 408, height: 62 },
      value: { left: 1925, top, width: 175, height: 62 },
      valueTight: { left: 1980, top: top + 4, width: 120, height: 54 },
    })),
  ],
  // Both on the right half, clear of the material slots (a 2nd appears from +3): the "Keep upgrading?"
  // overlay covers the game's top left (5.0.59 hid and showed itself over and over when a probe sat there).
  panelProbes: [
    { x: 2000, y: 960 },
    { x: 2128, y: 800 },
  ],
};
/** "Upgrade Phase" (or "Reached max upgrade level" at +5) under the piece circle. */
/**
 * The sub-stat values (not the main stat: "7.5" read as "71.5" at zoom 2) are read at this zoom. At 1920x1080 a "+9%" read as "+3%" at zoom 1 and right at 2 and above
 * (live finding 2026-11-21, Offering of the Void); the roll-range check caught it, but the piece was lost.
 */
export const VALUE_ZOOM = 2;
/** Zoom of the second, tight-crop read of each sub-stat value (9 and 3 swap between zooms and window sizes; two crops rarely slip together). */
export const VALUE_TIGHT_ZOOM = 1;
/** Zoom of the second read of the MAIN stat value (Storage pop-up); the game's main-stat table decides between the two reads. */
export const MAIN_ALT_ZOOM = 2;

const UPGRADE_PHASE: Rect = { left: 592, top: 1006, width: 688, height: 60 };
/** The orange button under the piece's stats: reads "Upgrade", and "Reached max upgrade level" at +5 (measured by the desktop shell on the owner's 2026-12-04 stills). */
export const UPGRADE_BUTTON: Rect = { left: 1510, top: 1227, width: 560, height: 73 };

/**
 * The piece picture inside the round icon on the Upgrade screen (second signal for the set, src/domain/ocr/pieceIcon.ts).
 * Measured on the owner's captures 174-256 (2026-11-22; 1600x900, 1920x1080 and 1280x720 scaled to the 2560 reference): the
 * disc is about 440 wide centred near x 920, y 600; this square holds the art and was the best of 9 candidate rectangles.
 */
export const PIECE_ICON_RECT: Rect = { left: 750, top: 410, width: 360, height: 360 };

export function upgradeReadRequest(): ScreenReadRequest {
  const base = fragmentReadRequest(UPGRADE_LAYOUT, false);
  return { ...base, regions: [...base.regions, { key: 'phase', rect: UPGRADE_PHASE, mode: 'text' }, { key: 'button', rect: UPGRADE_BUTTON, mode: 'text' }], bitmaps: [...(base.bitmaps ?? []), { key: 'pieceicon', rect: PIECE_ICON_RECT }] };
}

/**
 * The lighter read between full reads (the "Keep upgrading?" overlay): the "+N" badge, the five values and the
 * screen check (phase and button text). An upgrade changes the badge and at least one value, so a change here triggers a full read.
 */
export function upgradeQuickRequest(): ScreenReadRequest {
  const full = upgradeReadRequest();
  // The button is included so the button-only "max" rule (upgradeScreen) works here too; the quick key below still compares only the badge and the values.
  return { ...full, regions: full.regions.filter((r) => r.key === 'level' || r.key === 'phase' || r.key === 'button' || r.key.startsWith('value')), bitmaps: [] };
}

/** What the quick read compares: the badge and the values (the same keys a full read has). */
export function upgradeQuickKey(reply: ScreenReadReply): string {
  return ['level', ...UPGRADE_LAYOUT.rows.map((_, i) => `value${i}`)].map((k) => reply.texts[k] ?? '').join('|');
}

/** Which Upgrade screen is showing: 'upgrade' (can still be upgraded), 'max' (+5 reached), or null (another screen). */
export function upgradeScreen(reply: ScreenReadReply): 'upgrade' | 'max' | null {
  if (!looksLikePopup(UPGRADE_LAYOUT, reply)) return null;
  const t = letters(reply.texts.phase ?? '');
  if (t.includes('reachedmax') || editDistance(t, 'reachedmaxupgradelevel') <= 4) return 'max';
  // The button reads "Reached max upgrade level" at +5 even when the phase text is unclear (2026-12-04 stills).
  const b = letters(reply.texts.button ?? '');
  if (b.includes('reachedmax') || (b.length >= 12 && editDistance(b, 'reachedmaxupgradelevel') <= 4)) return 'max';
  if (t.includes('upgradephase') || editDistance(t, 'upgradephase') <= 2) return 'upgrade';
  return null;
}

/** What the OCR engine read from one pop-up. Empty strings mean nothing was read. */
export interface FragmentScreenRead {
  title: string;
  /** The set's name from the panel's "Set Effect" box, when the screen has one (a second signal for the set). */
  setEffect?: string;
  /** The box one row higher (+0 pieces). */
  setEffectUp?: string;
  /** The title scrolls sideways (the Upgrade screen), so it is matched against the loop of set and slot names; a title merely cut off by a narrow pop-up is not (2026-11-22). */
  scrollingTitle?: boolean;
  /** The piece picture (Upgrade screen only), for the second signal on the set; used only when parseFragmentScreen is given the picture descriptors. */
  iconCrop?: GrayImage;
  numeral: string;
  level: string;
  rarityColor: [number, number, number];
  /** `valueAlt` (main stat row only): a second read at zoom 2, because "11%" can read as "1%" at zoom 1 (live 2026-11-21, 8 of 590 pieces). */
  /** `valueTight`: a second read of the value from the tighter crop (sub-stat rows only), to catch digit slips such as 9 read as 3. */
  rows: { label: string; value: string; valueTight?: string; valueAlt?: string; valueThird?: string }[];
}

/** Region request for the screen reader (see electron/screenReader.ts). */
export interface ScreenReadRequest {
  refWidth: number;
  refHeight: number;
  regions: { key: string; rect: Rect; mode: 'text' | 'value' | 'numeral' | 'level'; fallback?: Rect; zoom?: number }[];
  probes: { key: string; x: number; y: number }[];
  bitmaps?: { key: string; rect: Rect; zoom?: number }[];
  snapshot?: Rect;
}

export interface ScreenReadReply {
  width: number;
  height: number;
  texts: Record<string, string>;
  colors: Record<string, [number, number, number]>;
  bitmaps?: Record<string, { width: number; height: number; data: string }>;
  snapshot?: string;
  /** Timings of a live read (desktop app): whole read, capture, text reading, slowest region. */
  ms?: number;
  captureMs?: number;
  ocrMs?: number;
  cropMs?: number;
  slowest?: { key: string; mode: string; ms: number };
}

/**
 * The trash button on the storage pop-up (top left, next to the lock), measured on the owner's screenshots 168
 * (off) and 169 (on), 2026-10-25: its face is grey (212) when off and red/pink (193, 72, 95) when on. The
 * Fragment Analysis pass clicks it on Discard pieces; it only marks a piece (never Dismantle).
 */
export const STORAGE_TRASH = {
  button: { x: 544, y: 326 } as Point,
  probes: [
    { x: 515, y: 320 },
    { x: 573, y: 320 },
    { x: 544, y: 304 },
    { x: 520, y: 360 },
  ] as Point[],
};

/** The storage pop-up read plus the trash button's colour. */
export function storageMarkRequest(): ScreenReadRequest {
  const base = fragmentReadRequest(STORAGE_LAYOUT, false);
  return { ...base, probes: [...base.probes, ...STORAGE_TRASH.probes.map((p, i) => ({ key: `trash${i}`, ...p }))] };
}

/** True when the trash button is red (the piece is marked); most probes must agree. */
export function trashMarked(reply: ScreenReadReply): boolean {
  const red = STORAGE_TRASH.probes.filter((_, i) => {
    const [r, g, b] = reply.colors[`trash${i}`] ?? [0, 0, 0];
    return r > 150 && r - g > 70 && r - b > 50;
  }).length;
  return red >= 3;
}

/** True when the trash button is there and grey (unmarked): a check that the click goes to the right spot. */
export function trashUnmarked(reply: ScreenReadReply): boolean {
  const grey = STORAGE_TRASH.probes.filter((_, i) => {
    const [r, g, b] = reply.colors[`trash${i}`] ?? [0, 0, 0];
    return Math.max(r, g, b) - Math.min(r, g, b) < 18 && r > 180 && r < 235;
  }).length;
  return grey >= 3;
}

/** The pop-up area kept as a small picture for the review list. */
export const STORAGE_SNAPSHOT: Rect = { left: 330, top: 250, width: 1900, height: 950 };

export function fragmentReadRequest(layout: FragmentScreenLayout, withSnapshot = false): ScreenReadRequest {
  return {
    refWidth: layout.refWidth,
    refHeight: layout.refHeight,
    regions: [
      { key: 'title', rect: layout.title, mode: 'text' },
      ...(layout.setEffect ? [{ key: 'seteffect', rect: layout.setEffect, mode: 'text' as const }] : []),
      ...(layout.setEffectUp ? [{ key: 'seteffectup', rect: layout.setEffectUp, mode: 'text' as const }] : []),
      { key: 'level', rect: layout.level, mode: 'level' },
      ...layout.rows.flatMap((r, i) => [
        { key: `label${i}`, rect: r.label, mode: 'text' as const },
        { key: `value${i}`, rect: r.value, mode: 'value' as const, zoom: i === 0 ? undefined : VALUE_ZOOM, fallback: r.valueTight },
        ...(i === 0 && layout.setEffect ? [{ key: 'value0b', rect: r.value, mode: 'value' as const, zoom: MAIN_ALT_ZOOM }] : []),
        ...(i > 0 && layout.setEffect ? [{ key: `value${i}c`, rect: r.value, mode: 'value' as const, zoom: 1 }] : []),
        ...(i > 0 && r.valueTight ? [{ key: `value${i}b`, rect: r.valueTight, mode: 'value' as const, zoom: VALUE_TIGHT_ZOOM }] : []),
      ]),
    ],
    probes: [
      { key: 'rarity', ...layout.rarityProbe },
      ...layout.panelProbes.map((p, i) => ({ key: `panel${i}`, ...p })),
      ...('nextArrowProbes' in layout ? [...(layout as StorageScreenLayout).nextArrowProbes.stroke.map((p, i) => ({ key: `arrow${i}`, ...p })), { key: 'arrowInside', ...(layout as StorageScreenLayout).nextArrowProbes.inside }] : []),
    ],
    // The numeral badge is read from its pixels (numeral.ts); text recognition confuses "IV" and "V".
    bitmaps: [{ key: 'numeral', rect: layout.numeral, zoom: 2 }],
    snapshot: withSnapshot ? STORAGE_SNAPSHOT : undefined,
  };
}

/** True when the light pop-up panel is where the layout expects it (the pop-up is open). */
export function looksLikePopup(layout: FragmentScreenLayout, reply: ScreenReadReply): boolean {
  return layout.panelProbes.every((_, i) => {
    const c = reply.colors[`panel${i}`];
    return !!c && Math.min(...c) >= 200;
  });
}

const luma = ([r, g, b]: [number, number, number]) => 0.299 * r + 0.587 * g + 0.114 * b;

/** True when the ">" arrow is drawn: white stroke points with a darker point inside the chevron. */
export function hasNextArrow(layout: StorageScreenLayout, reply: ScreenReadReply): boolean {
  const inside = reply.colors.arrowInside;
  if (!inside) return false;
  return layout.nextArrowProbes.stroke.every((_, i) => {
    const c = reply.colors[`arrow${i}`];
    return !!c && luma(c) >= 200 && luma(c) - luma(inside) >= 50;
  });
}

/** Text that identifies what is on screen, to notice when a click did not move to another fragment. */
export function readSignature(read: FragmentScreenRead): string {
  return [read.title, read.level, ...read.rows.map((r) => `${r.label}=${r.value}`)].join('|');
}

export function fragmentReadFromReply(layout: FragmentScreenLayout, reply: ScreenReadReply): FragmentScreenRead {
  const t = (k: string) => reply.texts[k] ?? '';
  const bmp = reply.bitmaps?.numeral ? decodeGray(reply.bitmaps.numeral) : null;
  return {
    title: t('title'),
    ...(layout.id === 'upgrade' && reply.bitmaps?.pieceicon ? (() => { const g = decodeGray(reply.bitmaps.pieceicon); return g ? { iconCrop: g } : {}; })() : {}),
    ...(layout.setEffect ? { setEffect: t('seteffect') } : {}),
    ...(layout.setEffectUp ? { setEffectUp: t('seteffectup') } : {}),
    numeral: bmp ? (readRomanNumeral(bmp) ?? '') : t('numeral'),
    level: t('level'),
    rarityColor: reply.colors.rarity ?? [0, 0, 0],
    rows: layout.rows.map((_, i) => ({ label: t(`label${i}`), value: t(`value${i}`), valueTight: i > 0 ? reply.texts[`value${i}b`] : undefined, valueAlt: i === 0 ? reply.texts['value0b'] : undefined, valueThird: i > 0 ? reply.texts[`value${i}c`] : undefined })),
  };
}

export interface FragmentScreenResult {
  /** Null when the set, slot, rarity, level or main stat could not be worked out. */
  draft: FragmentDraft | null;
  /** Piece name after the set name in the title (e.g. "Anomaly"), for display. */
  pieceName: string;
  /** Things the player should look at before saving. Empty when every check passed. */
  problems: string[];
  /** OCR slips that were repaired because only one reading fits the roll tables. */
  corrections: string[];
  validation: FragmentValidation | null;
  ok: boolean;
}

// ---------------------------------------------------------------------------------------------
// Fuzzy text helpers
// ---------------------------------------------------------------------------------------------

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** The empty 4th line of a piece below +1: "Unlock upon upgrading N" (fuzzy; its "N" is never a value). */
export function isUnlockLabel(label: string): boolean {
  const k = letters(label);
  if (k.length < 6) return false;
  return /unlock|upgrading/.test(k) || editDistance(k, 'unlockuponupgrading') <= 5;
}

/** Allowed OCR slips for a word of this length (about one per seven letters). */
const tolerance = (len: number) => Math.max(1, Math.floor(len / 7));

/** Stat names exactly as the game writes them on fragment pop-ups. Flat vs % is decided by the value. */
const STAT_LABELS: { text: string; stat: StatId }[] = [
  { text: 'Attack', stat: 'atkFlat' },
  { text: 'Defense', stat: 'defFlat' },
  { text: 'Health', stat: 'hpFlat' },
  { text: 'Critical Chance', stat: 'critRate' },
  { text: 'Critical Damage', stat: 'critDmg' },
  { text: 'Ego Recovery', stat: 'egoRecovery' },
  { text: 'Extra Damage', stat: 'extraDmg' },
  { text: 'Damage over time', stat: 'dotDmg' },
  { text: 'Passion Damage', stat: 'passionDmg' },
  { text: 'Order Damage', stat: 'orderDmg' },
  { text: 'Justice Damage', stat: 'justiceDmg' },
  { text: 'Void Damage', stat: 'voidDmg' },
  { text: 'Instinct Damage', stat: 'instinctDmg' },
];

/** Stat for a pop-up row label (without its "+N"), allowing small OCR slips. */
export function matchStatLabel(label: string): StatId | null {
  const k = letters(label);
  if (!k) return null;
  let best: { stat: StatId; d: number } | null = null;
  for (const l of STAT_LABELS) {
    const t = letters(l.text);
    const d = editDistance(k, t);
    if (d <= tolerance(t.length) && (!best || d < best.d)) best = { stat: l.stat, d };
  }
  return best?.stat ?? null;
}

/** Set whose name starts the title ("Tetra's Authority Ideal" -> Tetra's Authority), plus the rest of the title. */
/** The set named in the Set Effect box ("Snowflake of Our First Meeting (4)"), or null: the whole name, a few letters off at most. */
export function matchSetEffectName(gd: GameData, raw: string): string | null {
  const k = letters(raw);
  if (k.length < 5) return null;
  let best: { id: string; d: number } | null = null;
  let second = Infinity;
  for (const s of gd.sets) {
    for (const name of [s.name, ...s.aliases]) {
      const t = letters(name);
      if (t.length < 5) continue;
      // The count "(4)" is not a letter; a stray icon letter in front is one edit.
      const d = Math.min(editDistance(k, t), editDistance(k.slice(1), t) + 1);
      if (!best || d < best.d) {
        if (best && best.id !== s.id) second = Math.min(second, best.d);
        best = { id: s.id, d };
      } else if (s.id !== best.id) second = Math.min(second, d);
    }
  }
  return best && best.d <= tolerance(letters(raw).length) && second - best.d >= 2 ? best.id : null;
}

export function matchSetTitle(gd: GameData, title: string): { setId: string; rest: string } | null {
  const k = letters(title);
  if (!k) return null;
  let best: { setId: string; d: number; len: number } | null = null;
  for (const s of gd.sets) {
    for (const name of [s.name, ...s.aliases]) {
      const t = letters(name);
      if (t.length < 5) continue;
      // Compare against title prefixes one letter shorter/longer too, in case OCR dropped or added one.
      for (const len of [t.length - 1, t.length, t.length + 1]) {
        if (len > k.length) continue;
        const d = editDistance(k.slice(0, len), t);
        if (d <= tolerance(t.length) && (!best || d < best.d || (d === best.d && len > best.len))) best = { setId: s.id, d, len };
      }
    }
  }
  if (!best) return null;
  // Rest of the title: drop as many words as the set name's letters account for.
  const words = title.trim().split(/\s+/);
  let used = 0;
  let i = 0;
  while (i < words.length && used < best.len) used += letters(words[i++]).length;
  return { setId: best.setId, rest: words.slice(i).join(' ') };
}

/**
 * The set named in a title that scrolls sideways (the Upgrade screen, the owner's Mika run 2026-11-22). The title loops as "<set> <slot> <set> <slot> ...",
 * so a read is a slice of that loop that can start anywhere ("volution Suppression Battlefie", "yression Battlefield Evolution"). The slice is
 * compared with every window of every set's loop (all six slot names); the set must win by two edits over every other set.
 */
export function matchSetScrolling(gd: GameData, title: string): string | null {
  const k = letters(title);
  if (k.length < 14) return null;
  let best: { id: string; d: number } | null = null;
  let second = Infinity;
  for (const s of gd.sets) {
    const t = letters(s.name);
    if (t.length < 5) continue;
    let d = Infinity;
    for (const slot of gd.slots) {
      const loop = t + letters(slot.name);
      const text = loop.repeat(Math.ceil(k.length / loop.length) + 2);
      for (let start = 0; start < loop.length; start++) d = Math.min(d, editDistance(k, text.slice(start, start + k.length)));
    }
    if (!best || d < best.d) {
      if (best) second = Math.min(second, best.d);
      best = { id: s.id, d };
    } else second = Math.min(second, d);
  }
  return best && best.d <= tolerance(k.length) && second - best.d >= 2 ? best.id : null;
}

/** Rarity from the badge colour (orange = Legendary, blue = Rare, green = Uncommon). */
export function rarityFromColor(gd: GameData, [r, g, b]: [number, number, number]): RarityId | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 80 || max - min < 60) return null; // grey/white/dark: not a badge
  let hue: number;
  if (max === r) hue = (60 * ((g - b) / (max - min)) + 360) % 360;
  else if (max === g) hue = 60 * ((b - r) / (max - min)) + 120;
  else hue = 60 * ((r - g) / (max - min)) + 240;
  const by = (color: string) => gd.rarities.find((x) => x.color === color)?.id ?? null;
  if (hue >= 15 && hue <= 55) return by('gold');
  if (hue >= 185 && hue <= 235) return by('blue');
  if (hue >= 80 && hue <= 160) return by('green');
  return null;
}

/** "+27.0%" -> {27, pct}; "14%" -> {14, pct}; "+5" -> {5, flat}. */
export function parseValue(text: string): { value: number; pct: boolean } | null {
  const t = text.replace(/\s+/g, '').replace(/,/g, '.');
  const m = /^\+?(\d+(?:\.\d+)?)(%?)$/.exec(t);
  if (!m) return null;
  return { value: Number(m[1]), pct: m[2] === '%' };
}

/** "Critical Damage +2" -> {name: "Critical Damage", upgrades: 2}. */
export function splitLabel(text: string): { name: string; upgrades: number } {
  const m = /^(.*?)\s*\+\s*(\d)\s*$/.exec(text.trim());
  if (m) return { name: m[1], upgrades: Number(m[2]) };
  return { name: text.trim(), upgrades: 0 };
}

const PCT_OF: Partial<Record<StatId, StatId>> = { atkFlat: 'atkPct', defFlat: 'defPct', hpFlat: 'hpPct' };

function statFor(base: StatId, pct: boolean): StatId {
  return pct ? (PCT_OF[base] ?? base) : base;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Levels whose main-stat value (from the game's table) fits any of the read values; empty when there is no table for this stat and rarity. */
function mainStatLevels(gd: GameData, stat: StatId, rarity: RarityId, values: number[]): number[] {
  if (!gd.gameTables?.mainStats[stat]?.[rarity]) return [];
  const tol = gd.statById[stat]?.percent ? 0.051 : 0.51;
  const out: number[] = [];
  for (let lv = 0; lv <= gd.rarityById[rarity].maxLevel; lv++) {
    const m = mainStatValueAt(gd, stat, rarity, lv);
    if (m && values.some((v) => Math.abs(m.value - v) <= tol)) out.push(lv);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

export function parseFragmentScreen(gd: GameData, read: FragmentScreenRead, icons?: PieceIconSet): FragmentScreenResult {
  const problems: string[] = [];
  const corrections: string[] = [];
  const fail = (pieceName = ''): FragmentScreenResult => ({ draft: null, pieceName, problems, corrections, validation: null, ok: false });

  let set = matchSetTitle(gd, read.title);
  let unreadSet: string | null = null;
  // Second signal (2026-11-21): the Set Effect box shows the whole name even when a long title is cut off. Both must
  // agree; a title that cannot be matched falls back to the box; a disagreement is unknown, never a guess.
  const effectIds = [read.setEffect, read.setEffectUp].map((t) => (t ? matchSetEffectName(gd, t) : null)).filter((x): x is string => !!x);
  if (new Set(effectIds).size > 1) problems.push(`The Set Effect box reads two different sets ("${read.setEffect}" / "${read.setEffectUp}"), so I did not pick one.`);
  const effectSet = new Set(effectIds).size === 1 ? effectIds[0] : null;
  if (set && effectSet && set.setId !== effectSet) {
    problems.push(`The title reads "${read.title}" but the Set Effect box reads "${read.setEffect}", so I did not pick a set.`);
    set = null;
  } else if (!set && effectSet) {
    set = { setId: effectSet, rest: '' };
    corrections.push(`Set: the title "${read.title || 'nothing'}" is cut off, used the Set Effect box "${read.setEffect}".`);
  } else if (!set) {
    const scrolled = read.scrollingTitle ? matchSetScrolling(gd, read.title) : null;
    if (scrolled) {
      set = { setId: scrolled, rest: '' };
      corrections.push(`Set: the title "${read.title}" is scrolling; matched it against the loop of set and slot names.`);
    } else unreadSet = `Could not recognize the set in the title "${read.title || '(nothing read)'}".`;
  }
  // Second signal (Phase 5): the piece picture. It never overrides a text read and only fills in when the text named no
  // set; a disagreement leaves the set unknown. It needs the slot (the numeral badge) and is skipped after any other set problem.
  const iconSlot = gd.slots.find((s) => s.numeral === read.numeral.toUpperCase().replace(/[^IV]/g, ''))?.id ?? null;
  const icon = icons && read.iconCrop && iconSlot && problems.length === 0 ? readPieceIcon(icons, read.iconCrop, iconSlot) : null;
  if (icon) {
    const setName = (id: string) => gd.sets.find((s) => s.id === id)?.name ?? id;
    const d = decideSetWithIcon(set?.setId ?? null, icon, setName);
    if (d.problem) {
      problems.push(d.problem);
      set = null;
      unreadSet = null;
    } else if (!set && d.setId) {
      set = { setId: d.setId, rest: '' };
      if (d.correction) corrections.push(d.correction);
      unreadSet = null;
    }
  }
  if (unreadSet) problems.push(unreadSet);
  const rarity = rarityFromColor(gd, read.rarityColor);
  if (!rarity) problems.push('Could not tell the rarity from the badge color.');
  const lv = /(\d+)/.exec(read.level);
  let level = lv ? Number(lv[1]) : null;
  // A level above the rarity's maximum is a misread (a slanted 3 read as 7): the sub-stat roll marks below decide.
  if (level !== null && rarity && level > gd.rarityById[rarity].maxLevel) level = null;

  // Rows: main stat, then sub-stats until the first row with no value or the "Set Effect" heading.
  const rows: { stat: StatId; value: number; upgrades: number; label: string; alt?: number; third?: number }[] = [];
  let mainAlt: { value: number; pct: boolean } | null = null;
  for (let i = 0; i < read.rows.length; i++) {
    const row = read.rows[i];
    if (i > 0 && editDistance(letters(row.label), 'seteffect') <= 2) break;
    // "? Unlock upon upgrading 1": the 4th line of a +0 piece on the Upgrade screen (its "1" is not a value).
    if (i > 0 && isUnlockLabel(row.label)) break;
    const v = parseValue(row.value);
    if (!v) {
      if (row.value.trim()) problems.push(`Could not read the value "${row.value}" in row ${i + 1}.`);
      break;
    }
    const { name, upgrades } = splitLabel(row.label);
    const base = matchStatLabel(name);
    if (!base) {
      problems.push(`Unknown stat name "${row.label}" in row ${i + 1}.`);
      return fail(set?.rest);
    }
    if (i === 0 && row.valueAlt) mainAlt = parseValue(row.valueAlt);
    const tight = i > 0 && row.valueTight ? parseValue(row.valueTight) : null;
    const third = i > 0 && row.valueThird ? parseValue(row.valueThird) : null;
    rows.push({ stat: statFor(base, v.pct), value: v.value, upgrades, label: row.label, ...(tight && tight.pct === v.pct && tight.value !== v.value ? { alt: tight.value } : {}), ...(third && third.pct === v.pct ? { third: third.value } : {}) });
  }
  if (rows.length === 0) {
    problems.push('No main stat was read.');
    return fail(set?.rest);
  }
  const [main, ...subRows] = rows;
  if (main.upgrades) problems.push(`The main stat should not show "+${main.upgrades}".`);

  // Slot: three independent clues, which must not disagree. The main stat decides slots I-III on its
  // own; the numeral badge and a slot word at the end of the title ("... Ideal") cover the rest.
  const candidates = gd.slots.filter((s) => s.mainStats.includes(main.stat));
  const numeral = read.numeral.toUpperCase().replace(/[^IV]/g, '');
  const byNumeral = numeral ? (gd.slots.find((s) => s.numeral === numeral) ?? null) : null;
  const byTitle = set?.rest ? (gd.slots.find((s) => letters(s.name) === letters(set.rest)) ?? null) : null;
  let slot: SlotId | null = null;
  if (candidates.length === 0) problems.push(`${gd.statById[main.stat]?.label ?? main.stat} cannot be a main stat.`);
  else {
    const clues = [candidates.length === 1 ? candidates[0] : null, byNumeral, byTitle].filter((s): s is NonNullable<typeof s> => !!s);
    const ids = new Set(clues.map((s) => s.id));
    if (ids.size > 1) {
      problems.push(`The slot clues disagree: main stat ${gd.statById[main.stat]?.label ?? main.stat}, badge "${read.numeral || '?'}", title "${read.title}".`);
    } else if (ids.size === 1) {
      const id = [...ids][0];
      if (candidates.some((s) => s.id === id)) slot = id;
      else problems.push(`${gd.slotById[id].name} (${gd.slotById[id].numeral}) cannot have ${gd.statById[main.stat]?.label ?? main.stat} as its main stat.`);
    } else {
      problems.push(`Could not tell which slot this is (${candidates.map((s) => s.numeral).join('/')}); the badge could not be read.`);
    }
  }

  // Every upgrade adds exactly one sub-stat roll, so the "+N" marks also give the level. They decide when
  // nothing was read, and also when the badge contradicts them (at 1280x720 the Upgrade screen's "+1" badge
  // read as "0", 2026-10-25; a badge that fits the marks is kept).
  // The level comes from the main stat first (2026-12-04: the badge reads "+7" for +2 and +3, "+" for +1, nothing at +0): the game's
  // main-stat table has exactly one level per value. The badge is then only a hint; with no single table level the older rules decide.
  const mainLevels = rarity ? mainStatLevels(gd, main.stat, rarity, [main.value, ...(mainAlt && mainAlt.pct === (gd.statById[main.stat]?.percent ?? mainAlt.pct) ? [mainAlt.value] : [])]) : [];
  // The main stat overrules the badge only when the roll marks agree with it, or the badge is missing / impossible (a valid badge that the marks
  // support against the main stat falls through to the older badge + marks rules, and the roll-total checks decide).
  const fromMainLevel = rarity && mainLevels.length === 1 ? mainLevels[0] : null;
  const marksAgreeMain = fromMainLevel !== null && rarity ? subRows.reduce((n, x) => n + x.upgrades + 1, 0) - gd.rarityById[rarity].startingSubstats === fromMainLevel : false;
  const marksAgreeBadge = level !== null && rarity ? subRows.reduce((n, x) => n + x.upgrades + 1, 0) - gd.rarityById[rarity].startingSubstats === level : false;
  if (rarity && fromMainLevel !== null && (level === null || level === fromMainLevel || marksAgreeMain || !marksAgreeBadge)) {
    const fromMain = fromMainLevel;
    if (level !== fromMain && (level !== null || read.level.trim())) {
      const marksAgree = marksAgreeMain;
      corrections.push(`Upgrade level: read "${read.level || 'nothing'}", used +${fromMain} from the main stat${marksAgree ? ' (the sub-stat roll marks agree)' : ''}.`);
    }
    level = fromMain;
  } else if (rarity) {
    const r = gd.rarityById[rarity];
    const fromMarks = subRows.reduce((a, s) => a + s.upgrades + 1, 0) - r.startingSubstats;
    const subsFit = subRows.length === Math.min(r.maxSubstats, r.startingSubstats + fromMarks);
    const marksFit = fromMarks >= 0 && fromMarks <= r.maxLevel && subsFit;
    const badgeFits = level !== null && subRows.length === Math.min(r.maxSubstats, r.startingSubstats + level) && subRows.reduce((a, s) => a + s.upgrades + 1, 0) === r.startingSubstats + level;
    // A badge that contradicts the marks is only overruled when the main stat's value fits the marks' level and
    // not the badge's (a misread roll mark must not overrule a correct badge).
    const mainAt = (lv: number) => {
      const m = mainStatValueAt(gd, main.stat, rarity, lv);
      return !!m && Math.abs(m.value - main.value) <= (gd.statById[main.stat]?.percent ? 0.051 : 0.51);
    };
    if (marksFit && (level === null || (!badgeFits && mainAt(fromMarks) && !mainAt(level)))) {
      corrections.push(`Upgrade level: read "${read.level || 'nothing'}", used +${fromMarks} from the sub-stat roll marks.`);
      level = fromMarks;
    } else if (marksFit && level !== null && !badgeFits && level !== fromMarks && mainAt(fromMarks) === mainAt(level)) {
      // Badge and marks disagree and the main stat fits both or neither (2026-11-21): neither is trusted, so unknown.
      problems.push(`The upgrade badge reads +${level} but the sub-stat roll marks give +${fromMarks}, and the main stat does not settle it.`);
      level = null;
    }
  }
  if (level === null) problems.push(`Could not read the upgrade level ("${read.level || '(nothing read)'}").`);

  if (!set || !rarity || level === null || !slot) return fail(set?.rest);

  // Sub-stats with roll counts from the "+N" labels; repair dropped decimal points when only one reading fits.
  const substats: Substat[] = subRows.map((r) => {
    const rolls = r.upgrades + 1;
    let value = r.value;
    const roll = gd.substatRolls[r.stat]?.[rarity];
    if (r.alt !== undefined) {
      // Two crops of the same value disagree (live test 2026-11-21: "+9%" read as 3 at one zoom, right at another). The roll table
      // decides only when exactly one of the two readings is possible; otherwise the value is not trusted (problem, never a guess).
      const label = gd.statById[r.stat].label;
      const ok = (v: number) => !!roll && rolls <= maxRollsPerSubstat(gd, rarity) && v >= rolls * roll.min - 1e-6 && v <= rolls * roll.max + 1e-6;
      if (ok(r.alt) && !ok(value)) {
        corrections.push(`${label}: two reads differ (${value} and ${r.alt}); used ${r.alt}, the only one the roll table allows.`);
        value = r.alt;
      } else if (ok(value) === ok(r.alt) && ok(value) && r.third !== undefined && (r.third === value || r.third === r.alt)) {
        // Both readings fit the roll table; a third, independent crop (wide, zoom 1) sides with one of them: two of three reads agree.
        corrections.push(`${label}: two reads differ (${value} and ${r.alt}); a third read gave ${r.third}, used it (two of three reads agree).`);
        value = r.third;
      } else if (ok(value) === ok(r.alt)) {
        problems.push(`${label}: two reads of the value disagree (${value} and ${r.alt}) and the roll table does not settle it.`);
      }
    }
    if (roll && rolls <= maxRollsPerSubstat(gd, rarity)) {
      const fits = (v: number) => v >= rolls * roll.min - 1e-6 && v <= rolls * roll.max + 1e-6;
      if (!fits(value) && roll.step < 1 && fits(round1(value / 10))) {
        corrections.push(`${gd.statById[r.stat].label}: read ${value}, used ${round1(value / 10)} (a decimal point was missed).`);
        value = round1(value / 10);
      }
    }
    return { stat: r.stat, value, rolls };
  });
  let mainValue = main.value;
  // Two reads of the main stat (zoom 1 and 2) that differ: the game's main-stat table for this rarity and level decides, only when exactly one fits.
  if (mainAlt && mainAlt.pct === (gd.statById[main.stat]?.percent ?? mainAlt.pct) && mainAlt.value !== main.value) {
    const m = mainStatValueAt(gd, main.stat, rarity, level);
    const rng = mainStatRange(gd, main.stat, rarity);
    const tol = gd.statById[main.stat]?.percent ? 0.051 : 0.51;
    const fits = (v: number) => (m?.exact ? Math.abs(m.value - v) <= tol : !!rng && v >= rng[0] - 0.05 && v <= rng[1] + 0.05);
    if (fits(mainAlt.value) && !fits(main.value)) {
      corrections.push(`Main stat: two reads differ (${main.value} and ${mainAlt.value}); used ${mainAlt.value}, the only one the game's table allows.`);
      mainValue = mainAlt.value;
    } else if (fits(mainAlt.value) === fits(main.value)) {
      problems.push(`Main stat: two reads of the value disagree (${main.value} and ${mainAlt.value}) and the game's table does not settle it.`);
    }
  }
  const range = mainStatRange(gd, main.stat, rarity);
  if (range && gd.statById[main.stat]?.percent) {
    const inRange = (v: number) => v >= range[0] - 0.05 && v <= range[1] + 0.05;
    if (!inRange(mainValue) && inRange(round1(mainValue / 10))) {
      corrections.push(`Main stat: read ${mainValue}, used ${round1(mainValue / 10)} (a decimal point was missed).`);
      mainValue = round1(mainValue / 10);
    }
  }

  const draft: FragmentDraft = { slot, setId: set.setId, rarity, level, mainStat: { stat: main.stat, value: mainValue }, substats };
  const validation = validateFragment(gd, draft);
  problems.push(...validation.errors, ...validation.warnings);

  // Roll counts read from the labels must add up exactly: starting sub-stats + one per level.
  const r = gd.rarityById[rarity];
  const totalRolls = substats.reduce((a, s) => a + (s.rolls ?? 1), 0);
  if (substats.length === r.maxSubstats && totalRolls !== r.startingSubstats + level) {
    problems.push(`The "+N" marks add up to ${totalRolls} rolls, but a +${level} ${r.name} fragment has ${r.startingSubstats + level}.`);
  }
  for (const s of substats) {
    const roll = gd.substatRolls[s.stat]?.[rarity];
    const k = s.rolls ?? 1;
    if (roll && (s.value < k * roll.min - 1e-6 || s.value > k * roll.max + 1e-6)) {
      problems.push(`${gd.statById[s.stat].label} ${s.value} is outside what ${k} ${r.name} roll${k === 1 ? '' : 's'} can give (${round1(k * roll.min)}-${round1(k * roll.max)}).`);
    }
  }
  const unique = [...new Set(problems)];
  return { draft, pieceName: set.rest, problems: unique, corrections, validation, ok: unique.length === 0 };
}
