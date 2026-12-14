import type { Point, ScreenReadReply, ScreenReadRequest } from './fragmentScreen';

/**
 * Which screen of the game is showing, and the verified way to a wanted screen (live deep dive 2026-11-21/22, 1920x1080;
 * coordinates are the 2560x1440 reference, like every other reader). The lobby's background art is animated and changes
 * between visits, so no colour signature is used: the screen is named from the text in four small regions only.
 * Unknown stays unknown: nothing is ever clicked on a screen this file does not know.
 */
export type ScreenId =
  | 'lobby'
  | 'main-menu'
  | 'combatant-list'
  | 'details'
  | 'partner-list'
  | 'team-preset'
  | 'storage-fragments'
  | 'storage-materials'
  | 'storage-consumables'
  | 'storage-memory-code'
  | 'storage-currency'
  | 'archive'
  | 'achievement'
  | 'unknown';

const REGIONS = {
  /** Top-left screen title ("Combatant List", "Details", "Storage", ...); on the lobby it is the player's name. */
  title: { left: 190, top: 30, width: 760, height: 110 },
  /** Right carousel of the lobby ("Combatants / Sortie / Simulation / Chaos / Rescue"). */
  carousel: { left: 2050, top: 850, width: 400, height: 80 },
  /** The main menu's right-hand list ("Arkhianon Supply" ...). */
  menuItem: { left: 2000, top: 200, width: 540, height: 90 },
  /** Storage's bottom-left tab label ("Memory Fragments", "Materials", ...). */
  bottom: { left: 200, top: 1290, width: 560, height: 90 },
};

/** Storage's bottom bar: "Total quantity 590 / 1000" (the game's own count of fragments, a completeness check for a scan). */
export function storageTotalRequest(): ScreenReadRequest {
  return { refWidth: 2560, refHeight: 1440, regions: [{ key: 'total', rect: { left: 690, top: 1325, width: 520, height: 70 }, mode: 'text' }], probes: [] };
}

/** The fragment count the game shows, or null when the text is not clearly "N / 1000". */
export function readStorageTotal(reply: ScreenReadReply): number | null {
  const m = /(\d{1,4})\s*\/\s*1\s*0\s*0\s*0/.exec(reply.texts.total ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 1000 ? n : null;
}

export function screenRequest(): ScreenReadRequest {
  return {
    refWidth: 2560,
    refHeight: 1440,
    regions: [
      { key: 'title', rect: REGIONS.title, mode: 'text' },
      { key: 'carousel', rect: REGIONS.carousel, mode: 'text' },
      { key: 'menuitem', rect: REGIONS.menuItem, mode: 'text' },
      { key: 'bottom', rect: REGIONS.bottom, mode: 'text' },
    ],
    probes: [],
  };
}

const letters = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const has = (s: string | undefined, ...words: string[]) => words.some((w) => letters(s).includes(w));

export function classifyScreen(reply: ScreenReadReply): ScreenId {
  const t = reply.texts.title;
  const bottom = reply.texts.bottom;
  if (has(reply.texts.menuitem, 'arkhi', 'supply')) return 'main-menu';
  if (has(t, 'combatantlist')) return 'combatant-list';
  if (has(t, 'partnerlist')) return 'partner-list';
  if (has(t, 'teampreset')) return 'team-preset';
  if (has(t, 'storage')) {
    if (has(bottom, 'memoryfrag')) return 'storage-fragments';
    if (has(bottom, 'material')) return 'storage-materials';
    if (has(bottom, 'consum')) return 'storage-consumables';
    if (has(bottom, 'memorycode')) return 'storage-memory-code';
    if (has(bottom, 'currency')) return 'storage-currency';
    return 'unknown';
  }
  if (has(t, 'details')) return 'details';
  if (has(t, 'archive')) return 'archive';
  if (has(t, 'achievement')) return 'achievement';
  // The lobby: one of the carousel's words reads and no list/page title does.
  const c = letters(reply.texts.carousel);
  if (['combatants', 'sortie', 'simulation', 'chaos', 'rescue'].some((w) => c.includes(w))) return 'lobby';
  return 'unknown';
}

export const SCREEN_LABEL: Record<ScreenId, string> = {
  lobby: 'the lobby',
  'main-menu': 'the main menu',
  'combatant-list': 'the Combatant List',
  details: 'a character\'s Details page',
  'partner-list': 'the Partner List',
  'team-preset': 'Team Preset',
  'storage-fragments': 'Storage > Memory Fragments',
  'storage-materials': 'Storage > Materials',
  'storage-consumables': 'Storage > Consumables',
  'storage-memory-code': 'Storage > Memory Code',
  'storage-currency': 'Storage > Currency',
  archive: 'the Archive',
  achievement: 'the Achievements',
  unknown: 'a screen I do not know (a pop-up or another game screen)',
};

/** The only places a route may ever click (2560x1440 reference). All are navigation: none is Equip, Remove, Upgrade, Dismantle, trash, lock or a sort control. */
export const NAV = {
  /** "Combatants" in the lobby's right carousel. */
  lobbyCombatants: { x: 2220, y: 891 } as Point,
  /** The hamburger that opens the main menu (every screen except the lobby's pop-ups). */
  menu: { x: 2456, y: 68 } as Point,
  /** The X of the main menu. */
  menuClose: { x: 2461, y: 73 } as Point,
  /** "Storage" in the main menu's right-hand list. */
  menuStorage: { x: 2027, y: 649 } as Point,
  /** The back arrow (top left). From a menu screen it leads to the lobby, from Details to the Combatant List. */
  back: { x: 107, y: 67 } as Point,
  /** The first character card of the Combatant List. */
  firstCard: { x: 443, y: 453 } as Point,
  /** Storage's first tab (Memory Fragments). */
  storageFragmentsTab: { x: 128, y: 213 } as Point,
  /** The first fragment card in Storage's Memory Fragments grid. */
  firstFragmentCard: { x: 364, y: 253 } as Point,
};

export type NavGoal = 'combatant-list' | 'details' | 'storage-fragments';
export interface NavStep {
  click: Point;
  /** Why this click, for the log. */
  why: string;
}

const STORAGE_TABS: ScreenId[] = ['storage-fragments', 'storage-materials', 'storage-consumables', 'storage-memory-code', 'storage-currency'];

/** The next click from `from` towards `goal`; null when already there or when the screen is not one the route table knows. */
export function nextStep(from: ScreenId, goal: NavGoal): NavStep | null {
  if (from === 'unknown') return null;
  if (from === goal) return null;
  if (goal === 'combatant-list' || goal === 'details') {
    switch (from) {
      case 'lobby': return { click: NAV.lobbyCombatants, why: 'lobby > Combatants' };
      case 'main-menu': return { click: NAV.menuClose, why: 'close the main menu' };
      case 'details': return goal === 'details' ? null : { click: NAV.back, why: 'Details > Combatant List' };
      case 'combatant-list': return goal === 'details' ? { click: NAV.firstCard, why: 'open the first character' } : null;
      default: return { click: NAV.back, why: 'Back (to the lobby)' };
    }
  }
  // goal === 'storage-fragments'
  if (from === 'main-menu') return { click: NAV.menuStorage, why: 'main menu > Storage' };
  if (STORAGE_TABS.includes(from)) return { click: NAV.storageFragmentsTab, why: 'Storage tab > Memory Fragments' };
  return { click: NAV.menu, why: 'open the main menu' };
}

/** All route clicks, for the click-safety test. */
export const ROUTE_CLICKS: Point[] = Object.values(NAV);
