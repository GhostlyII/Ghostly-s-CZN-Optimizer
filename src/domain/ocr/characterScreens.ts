import type { GameData } from '../gameData';
import type { SlotId } from '../types';
import { editDistance, parseFragmentScreen, VALUE_TIGHT_ZOOM, VALUE_ZOOM, type FragmentScreenResult, type Point, type Rect, type ScreenReadReply, type ScreenReadRequest } from './fragmentScreen';

/**
 * Screens of the "equipment pass": Combatants → a character's Details page.
 *
 *  - Stats tab: name and the five stats the game shows (Attack, Defense, Health, Crit Chance, Crit DMG).
 *  - Memory Fragments tab: six slot circles; a filled slot glows warm, an empty one is grey.
 *  - Slot panel (after clicking a filled circle): the same stat lines as the storage pop-up.
 *  - The portrait column on the left; the selected portrait has bracket marks at x≈30.
 *
 * Everything is measured at 2560x1440 (Fullscreen Borderless) and scaled.
 */

export const REF_W = 2560;
export const REF_H = 1440;

/** Top-left page title: "Details" on the tabs, "Memory Fragments" on the slot panel. */
const TITLE: Rect = { left: 205, top: 38, width: 560, height: 64 };

export const DETAILS = {
  title: TITLE,
  tabs: { stats: { x: 311, y: 372 } as Point, partners: { x: 342, y: 640 } as Point, memoryFragments: { x: 405, y: 1043 } as Point, egoManifestation: { x: 405, y: 1178 } as Point },
  backArrow: { x: 107, y: 67 } as Point,
  // Stats tab
  name: { left: 1850, top: 198, width: 520, height: 84 } as Rect,
  level: { left: 1850, top: 342, width: 420, height: 70 } as Rect,
  /** Inside of the dark class-icon square above the name (the first of the three icons). */
  classIcon: { left: 1866, top: 134, width: 48, height: 48 } as Rect,
  // Memory Fragments tab: circle centres per slot
  circles: {
    shock: { x: 842, y: 890 },
    suppression: { x: 826, y: 538 },
    denial: { x: 1073, y: 230 },
    ideal: { x: 1418, y: 230 },
    desire: { x: 1664, y: 538 },
    imagination: { x: 1651, y: 890 },
  } as Record<SlotId, Point>,
  circleRingRadius: 95,
  /**
   * Two spots on the dark "+N" badge at the bottom right of a filled circle (offsets from the circle's
   * centre). Dark grey (about 80) on every filled slot, light (200+) on an empty one.
   */
  levelBadgeProbes: [
    { dx: 20, dy: 95 },
    { dx: 20, dy: 105 },
  ],
  /** The "Shock" label under circle I: only on the Memory Fragments tab. */
  /** The six slot name pills under the circles (Memory Fragments tab only). */
  slotLabels: {
    shock: { left: 740, top: 1030, width: 220, height: 64 },
    suppression: { left: 712, top: 683, width: 240, height: 64 },
    denial: { left: 960, top: 372, width: 220, height: 64 },
    ideal: { left: 1310, top: 372, width: 220, height: 64 },
    desire: { left: 1555, top: 683, width: 220, height: 64 },
    imagination: { left: 1540, top: 1030, width: 230, height: 64 },
  } as Record<SlotId, Rect>,
  /** "View Details" button on the right of the Memory Fragments tab. */
  viewDetails: { left: 1870, top: 468, width: 620, height: 64 } as Rect,
  // Portrait column
  bracketColumnX: 30,
  portraitPitch: 168,
  /** Lowest safe click in the column (the grid button starts below it). */
  columnMaxClickY: 1250,
};

/**
 * Affinity: the heart at the top right of the Stats tab opens the "Affinity Bonus" window, whose left
 * side lists the total bonus (Attack +24, Defense +7, Health +21); its X closes it. The heart is
 * measured on 89.png and 44.png (red at both lobes; absent on the Memory Fragments tab), the window
 * on the owner's 2560x1440 Affinity screenshot.
 */
export const AFFINITY = {
  heart: { x: 2440, y: 240 } as Point,
  /** The Affinity level written on the heart (2026-10-25: Rin 25, Beryl 16, Nia 15 read cleanly here). */
  number: { left: 2414, top: 222, width: 50, height: 38 } as Rect,
  /**
   * A second read of the same number: a tighter crop at zoom 3 (2026-11-21). Both reads must agree. Measured on the
   * Stats-tab fixtures at 2560/1920/1600/1280: the first read gives 45 for a 15 at 1920 and nothing for a 19 at 1600,
   * the tight crop at zoom 2 gives 1 for that 15 (in range, so wrong), and requiring agreement gave 0 wrong, 3 of 35 unknown.
   */
  numberSecond: { left: 2420, top: 226, width: 40, height: 30 } as Rect,
  numberSecondZoom: 3,
  /**
   * A third read (run 2, 2026-11-22): the same tight crop at zoom 4. Live at 1920x1080 the zoom-3 crop reads Rin's 25 as 29 every time while every
   * other crop and zoom (wide at 1-4, tight at 2, 4, 5) reads 25. It is only a tie-break for that one known confusion, see readAffinityLevel.
   */
  numberThirdZoom: 4,
  heartProbes: [
    { x: 2410, y: 230 },
    { x: 2470, y: 230 },
  ] as Point[],
  close: { x: 2161, y: 132 } as Point,
  tab: { left: 410, top: 105, width: 340, height: 76 } as Rect,
  rows: [937, 1012, 1089].map((y) => ({
    label: { left: 440, top: y - 32, width: 330, height: 64 } as Rect,
    value: { left: 815, top: y - 32, width: 170, height: 64 } as Rect,
  })),
};

/**
 * Partners tab (2026-10-25, measured on fixtures 148-155 at 1600x900): the partner's name, Promotion stars,
 * "Lv. X/cap" and "<passive> Lv. N" (N = Ego Manifestation + 1) at the top right; "Assign Partner" in the
 * middle when none is equipped. The "Check Stats" dropdown (reads "Close" when open) only exists on this tab;
 * when it is open the passive line sits lower.
 */
export const PARTNERS = {
  check: { left: 1872, top: 400, width: 470, height: 62 } as Rect,
  assign: { left: 1250, top: 765, width: 350, height: 62 } as Rect,
  name: { left: 1950, top: 138, width: 480, height: 70 } as Rect,
  level: { left: 1850, top: 284, width: 260, height: 62 } as Rect,
  passive: { left: 1970, top: 700, width: 520, height: 58 } as Rect,
  passiveLow: { left: 1970, top: 928, width: 520, height: 58 } as Rect,
  /** The five Promotion triangles: earned ones are orange outlines, the others grey. */
  stars: { left: 1862, top: 232, width: 204, height: 32 } as Rect,
};

/** Slot panel on the right of the Memory Fragments screen (after clicking a circle). */
export const SLOT_PANEL = {
  /** On the rarity label's solid colour (left of its small light dot): orange Legendary, blue Rare. */
  rarityProbe: { x: 1870, y: 175 } as Point,
  /** The "+N" badge right of the "Legendary" label; after the shorter "Rare" label it sits at levelShort. */
  /**
   * Re-measured 2026-11-21 on real captures: the old crop (2118,142,112,70, zoom 2) read nothing at 1280x720 and 1600x900 (143 of 144
   * live pieces); this one at zoom 3 reads "+5" on all 29 captures at 1280, 1600 and 1920.
   */
  level: { left: 2128, top: 146, width: 100, height: 64 } as Rect,
  levelZoom: 3,
  levelShort: { left: 2020, top: 142, width: 112, height: 70 } as Rect,
  title: { left: 1860, top: 222, width: 640, height: 68 } as Rect,
  /**
   * The set's name in the "Set Effect" box ("Snowflake of Our First Meeting (4)"). Added 2026-11-21: a long set name makes the
   * title above scroll like a marquee and arrive cut off at the left ("vflake of Our First Meeting Su"), which left every
   * Snowflake piece unread; this box always shows the whole name. Measured on fixtures 188-234 (1280, 1600, 1920).
   */
  setEffect: { left: 1938, top: 840, width: 560, height: 68 } as Rect,
  /** "Remove" when the piece is worn by this character; "Equip" when the panel only suggests one. */
  button: { left: 2250, top: 1300, width: 250, height: 66 } as Rect,
  rows: [365, 453, 529, 604, 680].map((y, i) => ({
    // Sub-stat labels run up to just before the values: a long label such as "Damage over time +1"
    // ends near x = 2285, and its "+1" roll mark must be inside.
    label: { left: i === 0 ? 1880 : 1915, top: y - 32, width: 400, height: 64 } as Rect,
    // Orange Health labels can read empty with the normal vertical margin. Retry only an empty
    // label with a tighter height, preserving the full width for long names and +N roll marks.
    labelTight: { left: i === 0 ? 1880 : 1915, top: y - 24, width: 400, height: 48 } as Rect,
    value: { left: 2320, top: y - 32, width: 180, height: 64 } as Rect,
    valueTight: { left: 2380, top: y - 28, width: 120, height: 56 } as Rect,
  })),
};

/**
 * The fragment list on the left of the Memory Fragments screen (three columns, five rows showing),
 * for "Equip for me". Measured on the owner's 2560x1440 screenshots.
 */
export const FRAGMENT_LIST = {
  cells: [238, 439, 639, 838, 1039].flatMap((y) => [138, 339, 539].map((x) => ({ x, y }) as Point)),
  /** Spots inside a card that show its orange-brown background (both side edges; the top-right corner can hold a lock icon). */
  cellProbes: [
    { dx: 79, dy: 0 },
    { dx: -79, dy: 0 },
  ],
  /** Inside the filter button: orange while a filter is active, white otherwise. */
  filterButtonProbe: { x: 486, y: 1216 } as Point,
  /** "Filter" heading of the filter panel, present while the panel is open. */
  filterHeader: { left: 1480, top: 45, width: 340, height: 80 } as Rect,
  /** The panel's Equip / Remove button (only clicked when it reads "Equip"). */
  equipButton: { x: 2375, y: 1333 } as Point,
};

/**
 * Spots no helper may ever click (live session 2026-11-21, measured at 1280x720 and doubled): the fragment list's sort
 * drop-down (re-clicking the current option FLIPS the sort direction) and its direction arrows, and the circular arrow
 * beside the Upgrade / Readjust button. The click function refuses these, so a future coordinate slip cannot reach them.
 */
export const NEVER_CLICK: { what: string; at: Point; radius: number }[] = [
  { what: "the fragment list's sort drop-down", at: { x: 194, y: 1200 }, radius: 60 },
  { what: "the fragment list's sort direction arrows", at: { x: 366, y: 1200 }, radius: 25 },
  { what: 'the circular arrow beside Upgrade / Readjust', at: { x: 1770, y: 1330 }, radius: 50 },
];

/** What `p` (2560x1440 reference) would hit among the never-click spots, or null. */
export function neverClickAt(p: Point): string | null {
  const hit = NEVER_CLICK.find((n) => Math.abs(n.at.x - p.x) < n.radius && Math.abs(n.at.y - p.y) < n.radius);
  return hit ? hit.what : null;
}

/**
 * The game's swap confirmation (the owner's screenshot, 2026-10-23, 147_game_equip-for-me_swap-confirm-dialog):
 * "The corresponding fragment is equipped by <name>. Would you like to equip it instead?" with Cancel and
 * Confirm. It appears after Equip / Change on a piece another character wears.
 */
export const SWAP_CONFIRM = {
  message: { left: 300, top: 570, width: 1960, height: 140 } as Rect,
  /** Centre of the orange Confirm button (Cancel is at x 871). */
  confirm: { x: 1688, y: 910 } as Point,
  /** On the Confirm button's orange, right of its label. */
  confirmProbe: { x: 1960, y: 910 } as Point,
};

/**
 * The game's fragment filter, set by Equip for me (the owner's screenshots, 2026-10-25, 160-166): the Filter
 * button under the list opens a panel on the right; Set → Select opens the "Select set" dialog (set cards in
 * two columns, about four rows in view, scrolled by dragging; a picked card turns white and its effect shows
 * below); Apply returns to the panel, which lists the picked sets; the panel's X closes it. Leaving the
 * Memory Fragments tab clears the filter, so the player cannot set it beforehand.
 */
export const SET_FILTER = {
  filterButton: { x: 552, y: 1198 } as Point,
  panelClose: { x: 2464, y: 82 } as Point,
  /** The panel's Reset: clears the set, grade, attribute and lock filters. */
  panelReset: { x: 2253, y: 1350 } as Point,
  setSelect: { x: 2134, y: 245 } as Point,
  /** The picked sets listed under Set in the panel, one per row (a build has at most three). */
  chips: [0, 1, 2].map((i) => ({ left: 1728, top: 355 + 102 * i, width: 672, height: 64 }) as Rect),
  dialogTitle: { left: 408, top: 120, width: 488, height: 64 } as Rect,
  apply: { x: 1720, y: 1278 } as Point,
  cancel: { x: 840, y: 1278 } as Point,
  /** The name of the set last clicked, above its effect. */
  description: { left: 600, top: 1002, width: 1480, height: 48 } as Rect,
  /** Per column: where its cards are found (a one-pixel strip clear of the names), its names and where to click. */
  columns: [
    { stripX: 1216, nameLeft: 582, nameWidth: 664, clickX: 845 },
    { stripX: 2096, nameLeft: 1458, nameWidth: 669, clickX: 1720 },
  ],
  /** The scrolling part of the dialog, between its title line and the effect box. */
  gridTop: 216,
  gridBottom: 971,
  cardHeight: 147,
  /** The usual gap between two cards (reference pixels); with the card height it gives the pitch used to cut a run that holds several cards. */
  cardGap: 25,
  nameTop: 22,
  nameHeight: 51,
  clickDy: 74,
  /** About three rows up, so the bottom row stays in view and no set is passed over. */
  scroll: { from: { x: 720, y: 896 } as Point, to: { x: 720, y: 384 } as Point },
};

const RING_ANGLES = [200, 250, 290, 340];

// ---------------------------------------------------------------------------------------------- requests

export function detailsRequest(): ScreenReadRequest {
  const probes: ScreenReadRequest['probes'] = [];
  for (const [slot, c] of Object.entries(DETAILS.circles)) {
    RING_ANGLES.forEach((a, i) => {
      const r = DETAILS.circleRingRadius;
      probes.push({ key: `ring_${slot}_${i}`, x: Math.round(c.x + r * Math.cos((a * Math.PI) / 180)), y: Math.round(c.y + r * Math.sin((a * Math.PI) / 180)) });
    });
  }
  for (const [slot, c] of Object.entries(DETAILS.circles)) DETAILS.levelBadgeProbes.forEach((o, i) => probes.push({ key: `badge_${slot}_${i}`, x: c.x + o.dx, y: c.y + o.dy }));
  AFFINITY.heartProbes.forEach((p, i) => probes.push({ key: `heart${i}`, ...p }));
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [
      { key: 'title', rect: DETAILS.title, mode: 'text' },
      { key: 'heartNum', rect: AFFINITY.number, mode: 'level' },
      { key: 'heartNum2', rect: AFFINITY.numberSecond, mode: 'level', zoom: AFFINITY.numberSecondZoom },
      { key: 'heartNum3', rect: AFFINITY.numberSecond, mode: 'level', zoom: AFFINITY.numberThirdZoom },
      { key: 'pcheck', rect: PARTNERS.check, mode: 'text' },
      { key: 'passign', rect: PARTNERS.assign, mode: 'text' },
      { key: 'name', rect: DETAILS.name, mode: 'text' },
      { key: 'level', rect: DETAILS.level, mode: 'text' },
      { key: 'viewDetails', rect: DETAILS.viewDetails, mode: 'text' },
      ...(Object.entries(DETAILS.slotLabels) as [SlotId, Rect][]).map(([slot, rect]) => ({ key: `slabel_${slot}`, rect, mode: 'text' as const })),
    ],
    probes,
    // The bracket column, one pixel wide, for finding the selected portrait.
    bitmaps: [
      { key: 'column', rect: { left: DETAILS.bracketColumnX - 2, top: 100, width: 4, height: 1240 } },
      { key: 'classIcon', rect: DETAILS.classIcon },
    ],
  };
}

export function slotPanelRequest(withSnapshot = false): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [
      { key: 'title', rect: DETAILS.title, mode: 'text' },
      { key: 'ptitle', rect: SLOT_PANEL.title, mode: 'text' },
      { key: 'pset', rect: SLOT_PANEL.setEffect, mode: 'text' },
      { key: 'plevel', rect: SLOT_PANEL.level, mode: 'level', zoom: SLOT_PANEL.levelZoom },
      { key: 'plevelShort', rect: SLOT_PANEL.levelShort, mode: 'level' },
      { key: 'pbutton', rect: SLOT_PANEL.button, mode: 'text' },
      ...SLOT_PANEL.rows.flatMap((r, i) => [
        { key: `plabel${i}`, rect: r.label, fallback: r.labelTight, mode: 'text' as const },
        { key: `pvalue${i}`, rect: r.value, mode: 'value' as const, zoom: i === 0 ? undefined : VALUE_ZOOM, fallback: r.valueTight },
        ...(i > 0 ? [{ key: `pvalue${i}c`, rect: r.value, mode: 'value' as const, zoom: 1 }] : []),
        ...(i > 0 && r.valueTight ? [{ key: `pvalue${i}b`, rect: r.valueTight, mode: 'value' as const, zoom: VALUE_TIGHT_ZOOM }] : []),
      ]),
    ],
    probes: [{ key: 'prarity', ...SLOT_PANEL.rarityProbe }],
    snapshot: withSnapshot ? { left: 1840, top: 110, width: 700, height: 640 } : undefined,
  };
}

export function affinityRequest(): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [
      { key: 'atab', rect: AFFINITY.tab, mode: 'text' },
      ...AFFINITY.rows.flatMap((r, i) => [
        { key: `alabel${i}`, rect: r.label, mode: 'text' as const },
        { key: `avalue${i}`, rect: r.value, mode: 'text' as const },
      ]),
    ],
    probes: [],
  };
}

/** The Memory Fragments screen with its fragment list: the slot panel plus the list's cells and filter state. */
export function fragmentListRequest(): ScreenReadRequest {
  const base = slotPanelRequest(false);
  return {
    ...base,
    regions: [...base.regions, { key: 'filterHeader', rect: FRAGMENT_LIST.filterHeader, mode: 'text' }],
    probes: [
      ...base.probes,
      { key: 'filterButton', ...FRAGMENT_LIST.filterButtonProbe },
      ...FRAGMENT_LIST.cells.flatMap((c, i) => FRAGMENT_LIST.cellProbes.map((p, j) => ({ key: `cell${i}_${j}`, x: c.x + p.dx, y: c.y + p.dy }))),
    ],
  };
}

/** The fragment list, plus the swap confirmation's message and Confirm button (Equip for me). */
export function fragmentListOrSwapRequest(): ScreenReadRequest {
  const base = fragmentListRequest();
  return {
    ...base,
    regions: [...base.regions, { key: 'swapMessage', rect: SWAP_CONFIRM.message, mode: 'text' }],
    probes: [...base.probes, { key: 'swapConfirm', ...SWAP_CONFIRM.confirmProbe }],
  };
}

// ---------------------------------------------------------------------------------------------- reading

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

export type DetailsView = 'stats-tab' | 'partners-tab' | 'fragments-tab' | 'slot-panel' | 'other';

/** Which screen is showing: the page title, and on Details whether the slot circles are there. */
export function detailsView(reply: ScreenReadReply): DetailsView {
  const t = letters(reply.texts.title ?? '');
  if (editDistance(t, 'details') <= 2) {
    // Partners tab: its "Check Stats" dropdown ("Close" when open), or "Assign Partner" with no partner.
    const pc = letters(reply.texts.pcheck ?? '');
    const pa = letters(reply.texts.passign ?? '');
    if (editDistance(pc, 'checkstats') <= 2 || pc === 'close' || editDistance(pa, 'assignpartner') <= 2) return 'partners-tab';
    // Memory Fragments tab: the "View Details" button, or any of the six slot names under the circles
    // (one alone is enough: character art behind the pills can spoil some of them).
    const vd = letters(reply.texts.viewDetails ?? '');
    if (vd.includes('viewdetail') || editDistance(vd, 'viewdetails') <= 2) return 'fragments-tab';
    const names: Record<string, string> = { shock: 'shock', suppression: 'suppression', denial: 'denial', ideal: 'ideal', desire: 'desire', imagination: 'imagination' };
    for (const [slot, word] of Object.entries(names)) {
      const r = letters(reply.texts[`slabel_${slot}`] ?? '');
      if (r && (r.includes(word) || editDistance(r, word) <= Math.max(1, Math.floor(word.length / 5)))) return 'fragments-tab';
    }
    // Stats tab: "Lv. 60/60" under the name.
    if (/lv/i.test(reply.texts.level ?? '')) return 'stats-tab';
    return 'other';
  }
  if (editDistance(t, 'memoryfragments') <= 2) return 'slot-panel';
  return 'other';
}

/**
 * The game's character, from the name on the Stats tab. An exact read is accepted. A read one letter off is
 * accepted only for names of five letters or more, and only when no other character's name is also within one
 * letter of it (the owner, 2026-11-20): "nika" is one letter from both Anika and Mika, so it is not guessed. Two names
 * that differ by one letter (Fei, Rei) cannot be told apart when the misread is itself a valid name.
 */
export function matchCharacterName(gd: GameData, raw: string): string | null {
  const k = letters(raw);
  if (k.length < 2) return null;
  const read = gd.characters.map((c) => ({ id: c.id, long: letters(c.name).length > 4, d: editDistance(k, letters(c.name)) }));
  const exact = read.find((x) => x.d === 0);
  if (exact) return exact.id;
  const near = read.filter((x) => x.d <= 1);
  return near.length === 1 && near[0].long ? near[0].id : null;
}

/**
 * Class icons on the Stats tab, as the share of bright (glyph) pixels in each cell of a 6x6 grid over
 * DETAILS.classIcon. Measured on the owner's 2026-11-20 screenshots (Fei, Rei at 2560x1440); the same class on
 * other characters and at 1600x900 is within 0.044 (Beryl, Nia, Rin), different classes 0.13 or more apart.
 * Only the classes of characters whose names are one letter apart are needed (item 11: Fei and Rei).
 */
export const CLASS_ICON_GRIDS: Partial<Record<string, number[]>> = {
  ranger: [0.28, 0.09, 0, 0, 0.09, 0.27, 0.23, 0.62, 0.44, 0.44, 0.62, 0.23, 0.03, 0.38, 0.56, 0.56, 0.38, 0.03, 0, 0.05, 0.69, 0.69, 0.05, 0, 0.06, 0.5, 0.34, 0.34, 0.5, 0.06, 0.09, 0.09, 0, 0, 0.09, 0.09],
  controller: [0, 0.2, 0.28, 0.28, 0.2, 0, 0.2, 0.22, 0, 0, 0.22, 0.2, 0.28, 0, 0.09, 0.09, 0, 0.28, 0.28, 0, 0.09, 0.09, 0, 0.28, 0.2, 0.22, 0, 0, 0.22, 0.2, 0, 0.2, 0.28, 0.28, 0.2, 0],
  striker: [0.14, 0.25, 0, 0, 0.25, 0.09, 0.17, 0.59, 0.27, 0.3, 0.69, 0.12, 0.02, 0.16, 0.48, 0.7, 0.16, 0.02, 0.16, 0.55, 0.7, 0.42, 0.53, 0.16, 0.2, 0.61, 0.45, 0.44, 0.58, 0.17, 0.31, 0.06, 0.09, 0.08, 0.06, 0.31],
};
/** A class is read only when its icon is this close (mean difference per cell) and clearly closer than any other. */
const CLASS_ICON_MAX = 0.08;
const CLASS_ICON_MARGIN = 0.05;

/** The 6x6 bright-pixel grid of a gray bitmap (bright = glyph, over 140). */
export function classIconGrid(b: { width: number; height: number; data: string }): number[] | null {
  const W = b.width, H = b.height;
  if (W < 12 || H < 12) return null;
  const bin = atob(b.data);
  if (bin.length < W * H) return null;
  const grid: number[] = [];
  for (let gy = 0; gy < 6; gy++)
    for (let gx = 0; gx < 6; gx++) {
      let bright = 0, n = 0;
      for (let y = Math.floor((gy * H) / 6); y < Math.floor(((gy + 1) * H) / 6); y++)
        for (let x = Math.floor((gx * W) / 6); x < Math.floor(((gx + 1) * W) / 6); x++) {
          n++;
          if (bin.charCodeAt(y * W + x) > 140) bright++;
        }
      grid.push(n ? bright / n : 0);
    }
  return grid;
}

/** The class whose icon is shown on the Stats tab, or null when it is not clearly one of the known icons. */
export function readClassIcon(reply: ScreenReadReply): string | null {
  const b = reply.bitmaps?.classIcon;
  const grid = b ? classIconGrid(b) : null;
  if (!grid) return null;
  const d = Object.entries(CLASS_ICON_GRIDS)
    .map(([cls, t]) => ({ cls, d: t!.reduce((sum, v, i) => sum + Math.abs(v - grid[i]), 0) / t!.length }))
    .sort((a, b) => a.d - b.d);
  if (!d.length || d[0].d > CLASS_ICON_MAX) return null;
  if (d.length > 1 && d[1].d - d[0].d < CLASS_ICON_MARGIN) return null;
  return d[0].cls;
}

/**
 * Characters whose name is one letter from another character's name of a different class (Fei and Rei):
 * an exact read of one can be a misread of the other, so the class icon has to agree.
 */
export function nameTwinClasses(gd: GameData, characterId: string): boolean {
  const me = gd.characterById[characterId];
  if (!me) return false;
  const k = letters(me.name);
  return gd.characters.some((c) => c.id !== me.id && c.class !== me.class && editDistance(k, letters(c.name)) <= 1);
}

export interface StatsTabRead {
  characterId: string | null;
  nameRead: string;
  level: number | null;
  problems: string[];
}

/** Who is open, from the Stats tab: the name, the level under it and, for Fei/Rei-like names, the class icon. */
export function readStatsTab(gd: GameData, reply: ScreenReadReply): StatsTabRead {
  const problems: string[] = [];
  const nameRead = (reply.texts.name ?? '').trim();
  let characterId = matchCharacterName(gd, nameRead);
  if (characterId && nameTwinClasses(gd, characterId)) {
    const cls = readClassIcon(reply);
    const want = gd.characterById[characterId].class;
    if (cls !== want) {
      const name = gd.characterById[characterId].name;
      problems.push(`The name reads "${name}", but the class icon above it ${cls ? `shows a ${cls}, not a ${want}` : 'could not be confirmed'}; ${name} is one letter from another character's name, so I did not guess and nothing was changed. Open the character's Stats tab with the name and icons fully visible, then press Resume.`);
      characterId = null;
    }
  } else if (!characterId) problems.push(`Could not recognize the character name "${nameRead || '(nothing read)'}" with certainty, so I did not guess and nothing was changed. Open the character's Stats tab with the name fully visible, then press Resume.`);
  // "Lv. 60/60"; the maximum after the slash is grey and often not read.
  const lv = /lv\.?\s*(\d{1,2})/i.exec(reply.texts.level ?? '');
  return { characterId, nameRead, level: lv ? Number(lv[1]) : null, problems };
}

/**
 * The Affinity level written on the Stats tab's heart (1-40), or null when it cannot be read with certainty: the two
 * reads of the number (AFFINITY.number and the tighter, larger numberSecond) must both be the same whole number.
 * Null sends the pass to its existing route (look again briefly, then the full pass opens the Affinity window).
 */
export function readAffinityLevel(reply: ScreenReadReply): number | null {
  const texts = [reply.texts.heartNum, reply.texts.heartNum2, reply.texts.heartNum3].map((t) => (t ?? '').replace(/\s+/g, ''));
  // Text that is not a number (a sign, a letter, three digits) is a bad read: unknown, as before.
  if (texts.some((t) => t !== '' && !/^\d{1,2}$/.test(t))) return null;
  // Run 2 (2026-11-22): an empty read says nothing (live: Tiphera's number was empty in the wide crop at 1280x720 while the tight crops read 33), so
  // it is left out; at least two reads must remain and they must all agree. Three reads that include a 5/9 slip (Rin: 25, 29, 25 at 1920) are decided
  // two to one, but only for that one measured confusion. One read alone, or any other disagreement, is unknown.
  const vals = texts.filter((t) => t !== '').map(Number);
  const ok = (n: number) => n >= 1 && n <= 40;
  if (vals.length < 2) return null;
  if (vals.every((v) => v === vals[0])) return ok(vals[0]) ? vals[0] : null;
  if (vals.length === 3) {
    const [a, b, c] = vals;
    if (a === b && slipFiveNine(a, c)) return ok(a) ? a : null;
    if (a === c && slipFiveNine(a, b)) return ok(a) ? a : null;
    if (b === c && slipFiveNine(b, a)) return ok(b) ? b : null;
  }
  return null;
}

/** The same number of digits, differing only where one read has a 5 and the other a 9. */
function slipFiveNine(a: number, b: number): boolean {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length || x === y) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i] && !((x[i] === '5' && y[i] === '9') || (x[i] === '9' && y[i] === '5'))) return false;
  return true;
}

/**
 * Ego Manifestation tab (live session 2026-11-21, 1280x720 captures of Rin E1, Rossweisse E6, Olga E0): six tall panels 01-06.
 * An unlocked panel shows a gold star under its number, a locked one a grey star and a padlock, so the Ego level (E0-E6) is
 * the number of gold stars: no text reading. The selected tab's name sits on a dark pill (about 51,51,51), every other
 * tab is on a light background. Points are measured at 1280x720 and doubled to the 2560x1440 reference.
 */
export const EGO = {
  pillProbes: [
    { x: 360, y: 1160 },
    { x: 500, y: 1196 },
  ] as Point[],
  starProbes: [
    { x: 910, y: 594 },
    { x: 1212, y: 610 },
    { x: 1468, y: 618 },
    { x: 1692, y: 624 },
    { x: 1884, y: 632 },
    { x: 2056, y: 638 },
  ] as Point[],
};

export function egoRequest(): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [{ key: 'title', rect: DETAILS.title, mode: 'text' }],
    probes: [...EGO.pillProbes.map((p, i) => ({ key: `egoPill${i}`, ...p })), ...EGO.starProbes.map((p, i) => ({ key: `egoStar${i}`, ...p }))],
  };
}

/**
 * The Ego Manifestation level (0-6) from the gold stars, or null when the screen is not that tab or any star is neither
 * clearly gold nor clearly grey, or a gold star follows a grey one (levels unlock in order). Never guesses.
 * Gold has red well above blue (measured 247,221,44 to 247,240,175); grey has red, green and blue within a few points.
 */
export function readEgoLevel(reply: ScreenReadReply): number | null {
  if (editDistance(letters(reply.texts.title ?? ''), 'details') > 2) return null;
  for (let i = 0; i < EGO.pillProbes.length; i++) {
    const c = reply.colors[`egoPill${i}`];
    if (!c || !(c[0] < 90 && c[1] < 90 && c[2] < 90)) return null;
  }
  let level = 0;
  let sawGrey = false;
  for (let i = 0; i < EGO.starProbes.length; i++) {
    const c = reply.colors[`egoStar${i}`];
    if (!c) return null;
    const [r, g, b] = c;
    const gold = r > 200 && g > 190 && r - b > 30;
    const grey = r > 140 && Math.abs(r - g) <= 12 && Math.abs(g - b) <= 15 && r - b <= 15;
    if (gold === grey) return null;
    if (gold) {
      if (sawGrey) return null;
      level++;
    } else sawGrey = true;
  }
  return level;
}

export function partnersRequest(): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [
      { key: 'title', rect: DETAILS.title, mode: 'text' },
      { key: 'pcheck', rect: PARTNERS.check, mode: 'text' },
      { key: 'passign', rect: PARTNERS.assign, mode: 'text' },
      { key: 'pname', rect: PARTNERS.name, mode: 'text' },
      { key: 'plevel', rect: PARTNERS.level, mode: 'text' },
      { key: 'ppassive', rect: PARTNERS.passive, mode: 'text' },
      { key: 'ppassiveLow', rect: PARTNERS.passiveLow, mode: 'text' },
    ],
    probes: [],
    bitmaps: [{ key: 'pstars', rect: PARTNERS.stars }],
  };
}

export interface PartnersTabRead {
  /** null = "Assign Partner" (none equipped); undefined = the name could not be matched. */
  partnerId: string | null | undefined;
  nameRead: string;
  level: number | null;
  promotion: number | null;
  ego: number | null;
  problems: string[];
}

/** Earned Promotion stars: each fifth of the strip with enough dark (orange) outline pixels. */
function promotionStars(reply: ScreenReadReply): number | null {
  const b = reply.bitmaps?.pstars;
  if (!b) return null;
  const bin = atob(b.data);
  let earned = 0;
  for (let k = 0; k < 5; k++) {
    let dark = 0;
    for (let y = 0; y < b.height; y++)
      for (let x = Math.floor((k * b.width) / 5); x < Math.floor(((k + 1) * b.width) / 5); x++) if (bin.charCodeAt(y * b.width + x) < 185) dark++;
    if (dark >= Math.max(3, (b.width * b.height) / 5 / 40)) earned++;
  }
  return earned;
}

/** The equipped partner from the Partners tab: who, level, Promotion and Ego Manifestation (passive Lv - 1). */
export function readPartnersTab(gd: GameData, reply: ScreenReadReply): PartnersTabRead {
  const problems: string[] = [];
  if (editDistance(letters(reply.texts.passign ?? ''), 'assignpartner') <= 2) return { partnerId: null, nameRead: '', level: null, promotion: null, ego: null, problems };
  const nameRead = (reply.texts.pname ?? '').trim();
  const k = letters(nameRead);
  let best: { id: string; d: number } | null = null;
  for (const p of gd.partners) {
    const d = editDistance(k, letters(p.name));
    if (d <= (p.name.length <= 4 ? 0 : 1) && (!best || d < best.d)) best = { id: p.id, d };
  }
  if (!best) problems.push(`Could not recognize the partner name "${nameRead || '(nothing read)'}".`);
  const lv = /lv\.?\s*(\d{1,2})/i.exec(reply.texts.plevel ?? '');
  const passive = [reply.texts.ppassive, reply.texts.ppassiveLow].map((t) => /lv\.?\s*(\d)/i.exec(t ?? '')).find(Boolean);
  const ego = passive ? Math.max(0, Math.min(4, Number(passive[1]) - 1)) : null;
  return { partnerId: best?.id, nameRead, level: lv ? Number(lv[1]) : null, promotion: promotionStars(reply), ego, problems };
}

/** The Affinity heart at the top right of the Stats tab (red at both lobes). */
export function affinityHeartVisible(reply: ScreenReadReply): boolean {
  return AFFINITY.heartProbes.every((_, i) => {
    const [r, g, b] = reply.colors[`heart${i}`] ?? [0, 0, 0];
    return r > 180 && g < 120 && b < 150;
  });
}

/** True while the Affinity Bonus window is open. */
export function affinityOpen(reply: ScreenReadReply): boolean {
  const t = letters(reply.texts.atab ?? '');
  return t.length > 0 && editDistance(t, 'affinitybonus') <= 2;
}

export type AffinityBonus = { atk: number; def: number; hp: number };

/**
 * The window's total bonus. A stat with no line yet gets 0; null when no line could be read, or a
 * line was found whose number could not be read.
 */
export function readAffinity(reply: ScreenReadReply): AffinityBonus | null {
  const out: AffinityBonus = { atk: 0, def: 0, hp: 0 };
  const keys: [string, keyof AffinityBonus][] = [
    ['attack', 'atk'],
    ['defense', 'def'],
    ['health', 'hp'],
  ];
  let found = 0;
  for (let i = 0; i < AFFINITY.rows.length; i++) {
    const label = letters(reply.texts[`alabel${i}`] ?? '');
    if (!label) continue;
    const hit = keys.find(([k]) => editDistance(label, k) <= 1);
    if (!hit) continue;
    const v = /\+?\s*(\d{1,4})/.exec(reply.texts[`avalue${i}`] ?? '');
    if (!v) return null;
    out[hit[1]] = Number(v[1]);
    found++;
  }
  return found ? out : null;
}

/**
 * Filled slots on the Memory Fragments tab. Two independent signs, either is enough (screenshots 47,
 * 136, 143 and 145):
 *  - the dark "+N" badge at the circle's bottom right (empty circles have none);
 *  - the ring glows in the piece's rarity colour (orange, blue or green) instead of the near-white grey
 *    of an empty circle: empty rings differ by at most about 7 between red, green and blue, filled
 *    ones by 17 or more.
 */
export function filledSlots(reply: ScreenReadReply): SlotId[] {
  const out: SlotId[] = [];
  const grey = (c: [number, number, number]) => (c[0] + c[1] + c[2]) / 3;
  for (const slot of Object.keys(DETAILS.circles) as SlotId[]) {
    let coloured = 0;
    for (let i = 0; i < RING_ANGLES.length; i++) {
      const c = reply.colors[`ring_${slot}_${i}`];
      if (c && Math.max(...c) - Math.min(...c) > 14) coloured++;
    }
    const badge = DETAILS.levelBadgeProbes.map((_, i) => reply.colors[`badge_${slot}_${i}`]);
    const darkBadge = badge.every((c) => c && grey(c) < 130);
    if (coloured >= 3 || darkBadge) out.push(slot);
  }
  return out;
}

/** Centre (reference y) of the selected portrait in the left column, from its bracket marks. */
export function selectedPortraitY(reply: ScreenReadReply): number | null {
  const b = reply.bitmaps?.column;
  if (!b) return null;
  const bin = atob(b.data);
  const dark: boolean[] = [];
  for (let y = 0; y < b.height; y++) {
    let s = 0;
    for (let x = 0; x < b.width; x++) s += bin.charCodeAt(y * b.width + x);
    dark.push(s / b.width < 150);
  }
  // Runs of dark rows; the brackets are two short runs about one portrait apart.
  const runs: [number, number][] = [];
  for (let y = 0; y < dark.length; y++) {
    if (!dark[y]) continue;
    const s = y;
    while (y + 1 < dark.length && dark[y + 1]) y++;
    runs.push([s, y]);
  }
  const scale = b.height / 1240;
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const gap = (runs[j][0] - runs[i][0]) / scale;
      if (gap >= 128 && gap <= 175) return 100 + ((runs[i][0] + runs[j][1]) / 2) / scale;
    }
  }
  return null;
}

/** Where to click for the next character, or null at the end of the list. */
export function nextPortraitClick(selectedY: number): Point | null {
  const y = Math.round(selectedY + DETAILS.portraitPitch);
  return { x: 107, y: Math.min(y, DETAILS.columnMaxClickY) };
}

/** What the panel's button says: "Remove" (worn here), "Equip", or something else (never clicked). */
/**
 * The list panel's main button: "Remove" (this piece is worn here), "Equip" (the slot is empty) or
 * "Change" (the slot holds another piece; pressing it swaps this one in, like Equip).
 */
export function panelButton(reply: ScreenReadReply): 'remove' | 'equip' | 'change' | 'other' {
  const b = letters(reply.texts.pbutton ?? '');
  if (editDistance(b, 'remove') <= 1) return 'remove';
  if (editDistance(b, 'equip') <= 1) return 'equip';
  if (editDistance(b, 'change') <= 1) return 'change';
  return 'other';
}

/**
 * The swap confirmation, if showing: whom the game says wears the piece (a character id when the name is
 * recognised, else null). Needs both the message and the orange Confirm button.
 */
export function readSwapConfirm(gd: GameData, reply: ScreenReadReply): { owner: string | null; raw: string } | null {
  const text = (reply.texts.swapMessage ?? '').replace(/\s+/g, ' ');
  if (!/equipped by/i.test(text) || !/instead/i.test(text)) return null;
  const [r, g, b] = reply.colors.swapConfirm ?? [0, 0, 0];
  if (!(r > 180 && g > 80 && g < 170 && b < 90)) return null;
  const m = text.match(/equipped by\s+(.+?)\s*[.,]?\s*would/i);
  const raw = (m?.[1] ?? '').trim();
  return { owner: raw ? matchCharacterName(gd, raw) : null, raw };
}

/** True while the filter panel covers the right side (it must be closed with ESC first). */
export function filterPanelOpen(reply: ScreenReadReply): boolean {
  const t = letters(reply.texts.filterHeader ?? '');
  return t.length > 0 && editDistance(t, 'filter') <= 1;
}

/** The filter panel: its heading and the sets listed under Set. */
export function setFilterPanelRequest(): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [{ key: 'filterHeader', rect: FRAGMENT_LIST.filterHeader, mode: 'text' }, ...SET_FILTER.chips.map((rect, i) => ({ key: `chip${i}`, rect, mode: 'text' as const }))],
    probes: [],
  };
}

/** The best matching set for a name read on screen, or null. */
export function matchSetName(gd: GameData, raw: string): string | null {
  const t = letters(raw);
  if (t.length < 4) return null;
  let best: { id: string; d: number } | null = null;
  for (const s of gd.sets) {
    const d = editDistance(t, letters(s.name));
    if (!best || d < best.d) best = { id: s.id, d };
  }
  return best && best.d <= Math.max(2, Math.floor(t.length / 6)) ? best.id : null;
}

/** The sets the filter panel lists under Set, in order (unreadable rows are left out). */
export function readFilterSets(gd: GameData, reply: ScreenReadReply): string[] {
  return SET_FILTER.chips.map((_, i) => matchSetName(gd, reply.texts[`chip${i}`] ?? '')).filter((id): id is string => !!id);
}

/** The "Select set" dialog: its title, the effect line and one pixel strip per column of cards. */
export function setDialogRequest(): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: [
      { key: 'dialogTitle', rect: SET_FILTER.dialogTitle, mode: 'text' },
      { key: 'setDesc', rect: SET_FILTER.description, mode: 'text' },
    ],
    probes: [],
    bitmaps: SET_FILTER.columns.map((c, i) => ({ key: `setcol${i}`, rect: { left: c.stripX - 2, top: SET_FILTER.gridTop, width: 4, height: SET_FILTER.gridBottom - SET_FILTER.gridTop } })),
  };
}

export function setDialogOpen(reply: ScreenReadReply): boolean {
  return editDistance(letters(reply.texts.dialogTitle ?? ''), 'selectset') <= 2;
}

/** A set card wholly in view in the dialog (reference coordinates), and whether it is picked (white). */
export interface SetCard {
  column: number;
  top: number;
  picked: boolean;
}

/**
 * The cards wholly in view: runs of rows that differ from the dialog's grey background (cards are a darker
 * grey, white when picked; names and icons inside them do not break a run). Cut-off cards at the top or
 * bottom are left out; they come into view after a scroll.
 */
export function readSetCards(reply: ScreenReadReply): SetCard[] {
  const out: SetCard[] = [];
  const span = SET_FILTER.gridBottom - SET_FILTER.gridTop;
  SET_FILTER.columns.forEach((_, column) => {
    const b = reply.bitmaps?.[`setcol${column}`];
    if (!b) return;
    const bin = atob(b.data);
    const scale = b.height / span;
    const row = (y: number) => {
      let s = 0;
      for (let x = 0; x < b.width; x++) s += bin.charCodeAt(y * b.width + x);
      return s / b.width;
    };
    const values = Array.from({ length: b.height }, (_, y) => row(y));
    // The orange "recommended" thumbs-up badge has white pixels that read as background for a few rows; a gap that short
    // inside a card is closed (the real gap between cards is about 25 reference pixels). Live finding 2026-11-21: Veiled
    // Radiance (badge on the strip) was skipped, so the helper reported the set as missing.
    const isCard = values.map((v) => Math.abs(v - 233) > 5);
    const maxGap = 10 * scale;
    for (let y = 0; y < values.length; y++) {
      if (!isCard[y]) continue;
      const start = y;
      for (;;) {
        if (y + 1 < values.length && isCard[y + 1]) { y++; continue; }
        let next = y + 1;
        while (next < values.length && !isCard[next]) next++;
        if (next < values.length && next - y - 1 <= maxGap) { y = next; continue; }
        break;
      }
      const len = (y - start + 1) / scale;
      // Two picked cards one above the other (Mika, 2026-11-23: Seth's Scarab and Healer's Journey): the shadow of a white card fills most of the gap, so
      // the run holds several cards. It is cut at the cards' fixed pitch (card height + the usual gap) and each card is judged on its own rows; a card
      // cut off by the edge of the grid is left out, as before.
      const pitch = SET_FILTER.cardHeight + SET_FILTER.cardGap;
      const n = Math.max(1, Math.round((len + SET_FILTER.cardGap) / pitch));
      const touchesTop = start === 0;
      const touchesBottom = y === values.length - 1;
      const fromEnd = touchesTop && !touchesBottom;
      if (n === 1 && (touchesTop || touchesBottom || len < SET_FILTER.cardHeight * 0.9)) continue;
      for (let k = 0; k < n; k++) {
        // A card cut off by the grid's top or bottom is left out; the others sit at the pitch, counted from the end that is not cut off.
        if ((k === 0 && touchesTop) || (k === n - 1 && touchesBottom)) continue;
        const first = n === 1 ? start : fromEnd ? y + 1 - Math.round(((n - k) * pitch - SET_FILTER.cardGap) * scale) : start + Math.round(k * pitch * scale);
        const last = n === 1 ? y : Math.min(y, first + Math.round(SET_FILTER.cardHeight * scale) - 1);
        // Rows that were closed over as a gap (the thumbs-up badge) do not count towards "white": a picked card with a badge gap would read as not picked.
        const run: number[] = [];
        for (let r = first; r <= last; r++) if (isCard[r]) run.push(values[r]);
        // Run 4 (2026-11-22, the owner's Mika run): a picked card with the orange thumbs-up badge on the strip (Healer's Journey, with its orange outline) is only
        // about half white, because the badge's orange rows are neither white nor grey, so "more than half white" called it not picked. The card is
        // picked when it has more white rows than grey card rows; the badge and outline rows count for neither. (Measured on the logged screenshot:
        // picked 28 white / 10 grey of 55 rows; every unpicked card 0 white / all grey.)
        const white = run.filter((v) => v >= 245).length;
        const grey = run.filter((v) => v >= 190 && v <= 232).length;
        out.push({ column, top: Math.round(SET_FILTER.gridTop + first / scale), picked: white > grey });
      }
    }
  });
  return out;
}

/** The name regions of the cards found by readSetCards. */
export function setNamesRequest(cards: SetCard[]): ScreenReadRequest {
  return {
    refWidth: REF_W,
    refHeight: REF_H,
    regions: cards.map((c, i) => {
      const col = SET_FILTER.columns[c.column];
      return { key: `setname${i}`, rect: { left: col.nameLeft, top: c.top + SET_FILTER.nameTop, width: col.nameWidth, height: SET_FILTER.nameHeight }, mode: 'text' as const };
    }),
    probes: [],
  };
}

export function setCardClick(card: SetCard): Point {
  return { x: SET_FILTER.columns[card.column].clickX, y: card.top + SET_FILTER.clickDy };
}

/** True when the filter button is orange, i.e. a filter is set. */
export function filterActive(reply: ScreenReadReply): boolean {
  const [r, g, b] = reply.colors.filterButton ?? [255, 255, 255];
  return r > 200 && g < 190 && b < 120;
}

/**
 * Cells of the fragment list that show a piece, in reading order; stops at the first empty one. A card of any
 * rarity counts (Legendary orange-brown, Rare blue...); an empty place is the panel's light grey. Counting only
 * orange cards stopped at a Rare piece and skipped the rest of the list (Diana's Ideal, 2026-10-25).
 */
export function filledListCells(reply: ScreenReadReply): number {
  let n = 0;
  for (let i = 0; i < FRAGMENT_LIST.cells.length; i++) {
    const card = FRAGMENT_LIST.cellProbes.some((_, j) => {
      const c = reply.colors[`cell${i}_${j}`];
      return !!c && Math.min(...c) < 190;
    });
    if (!card) break;
    n++;
  }
  return n;
}

/** Read the panel for a piece picked in the list (its button may say Equip or Remove). */
export function readListPanel(gd: GameData, reply: ScreenReadReply, slot: SlotId): FragmentScreenResult {
  return parseFragmentScreen(gd, panelInput(gd, reply, slot));
}

/**
 * The right-hand panel (worn piece or list selection) as parser input. A piece that is not fully
 * upgraded lists its locked lines as "Unlock upon upgrading N": those are not stats, and they give
 * the level when the panel shows no "+N" badge (an unlevelled piece has none, so the badge area
 * reads stray text): the next line opens at +N, so the piece is at +(N-1) at most - exactly that
 * when no badge is readable.
 */
function panelInput(gd: GameData, reply: ScreenReadReply, slot: SlotId | null) {
  const t = (k: string) => reply.texts[k] ?? '';
  const all = SLOT_PANEL.rows.map((_, i) => ({ label: t(`plabel${i}`), value: t(`pvalue${i}`), valueTight: reply.texts[`pvalue${i}b`], valueThird: i > 0 ? reply.texts[`pvalue${i}c`] : undefined }));
  const isUnlock = (label: string) => letters(label).startsWith('unlock') || editDistance(letters(label).slice(0, 19), 'unlockuponupgrading') <= 3;
  const unlockAt = all
    .filter((r) => isUnlock(r.label))
    .map((r) => Number((r.value.match(/\d+/) ?? r.label.match(/\d+/) ?? [''])[0]))
    .filter((n) => Number.isInteger(n) && n > 0);
  const rows = all.filter((r) => !isUnlock(r.label));
  const plusN = /^\s*\+\s*(\d)\s*$/;
  let level = plusN.test(t('plevel')) || !plusN.test(t('plevelShort')) ? t('plevel') : t('plevelShort');
  const badge = level.match(plusN);
  if (unlockAt.length && (!badge || Number(badge[1]) >= Math.min(...unlockAt))) level = `+${Math.min(...unlockAt) - 1}`;
  return { title: t('ptitle'), setEffect: t('pset'), numeral: slot ? gd.slotById[slot].numeral : '', level, rarityColor: reply.colors.prarity ?? [0, 0, 0], rows };
}

/**
 * The fragment list's side panel without knowing the slot circle (the "Keep upgrading?" overlay, round 2 R3):
 * the slot word at the end of the panel's title and the main stat decide.
 */
export function readListPanelAnySlot(gd: GameData, reply: ScreenReadReply): FragmentScreenResult {
  return parseFragmentScreen(gd, panelInput(gd, reply, null));
}

/** Read the slot panel; the slot is known from the circle that was clicked. */
export function readSlotPanel(gd: GameData, reply: ScreenReadReply, slot: SlotId): FragmentScreenResult {
  const t = (k: string) => reply.texts[k] ?? '';
  if (editDistance(letters(t('pbutton')), 'remove') > 1) {
    return { draft: null, pieceName: '', problems: [`The panel's button reads "${t('pbutton') || 'nothing'}", not "Remove", so this piece is not worn here.`], corrections: [], validation: null, ok: false };
  }
  return parseFragmentScreen(gd, panelInput(gd, reply, slot));
}
