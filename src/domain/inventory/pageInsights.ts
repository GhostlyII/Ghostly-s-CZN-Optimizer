import type { GameData } from '../gameData';
import type { PieceRank } from '../calc/rolls';
import { pieceRank } from '../calc/rolls';
import type { PiecePotential, PotentialSummary } from '../calc/potential';
import { emptyFilter } from './filter';
import type { Fragment, InventoryFilter, SlotId } from '../types';

/**
 * Inventory page helpers (page suggestions IN1-IN12, 2026-11-23). Display only: nothing here changes a score, a grade, a search
 * result or a saved build.
 */

/** Legendary pieces below max level whose average potential reaches this are worth upgrading (the "Enhance" preset's rule). */
export const UPGRADE_MIN_POTENTIAL = 55;

// ---- IN8: columns --------------------------------------------------------------------------------------------------------

export type ColumnId = 'slot' | 'set' | 'rarity' | 'level' | 'grade' | 'main' | 'subs' | 'cv' | 'potential' | 'equipped' | 'marks';

export const COLUMNS: { id: ColumnId; label: string; width: string; always?: boolean }[] = [
  { id: 'slot', label: 'Slot', width: '132px' },
  { id: 'set', label: 'Set', width: 'minmax(150px,1.2fr)' },
  { id: 'rarity', label: 'Rarity', width: '70px' },
  { id: 'level', label: 'Lvl', width: '62px' },
  { id: 'grade', label: 'Grade', width: '52px' },
  { id: 'main', label: 'Main stat', width: 'minmax(130px,1fr)' },
  { id: 'subs', label: 'Sub-stats', width: 'minmax(260px,2fr)' },
  { id: 'cv', label: 'CV', width: '52px' },
  { id: 'potential', label: 'Fragment Potential', width: '150px' },
  { id: 'equipped', label: 'Equipped', width: '170px' },
  { id: 'marks', label: 'Marks', width: '84px' },
];

export const COLUMNS_KEY = 'czno.inventoryColumns';
export const VIEW_STATE_KEY = 'czno.inventoryView';

const safeGet = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const safeSet = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not remembered */
  }
};

/** 5.0.138: the column ids that existed when the layout was saved; a column added since shows by default (new defaults apply automatically). */
export const COLUMNS_KNOWN_KEY = 'czno.inventoryColumnsKnown';
/** Layouts saved before 5.0.138 have no known list: they knew every column except the ones added later. */
const PRE_138_COLUMNS: ColumnId[] = ['slot', 'set', 'rarity', 'level', 'grade', 'main', 'subs', 'potential', 'equipped', 'marks'];

/** The columns the player chose (all by default); unknown ids from an older layout are dropped, and columns added since the save show. */
export function readColumns(): ColumnId[] {
  const all = COLUMNS.map((c) => c.id);
  try {
    const v = JSON.parse(safeGet(COLUMNS_KEY) ?? 'null');
    if (Array.isArray(v)) {
      let known: string[] = PRE_138_COLUMNS;
      try {
        const k = JSON.parse(safeGet(COLUMNS_KNOWN_KEY) ?? 'null');
        if (Array.isArray(k)) known = k;
      } catch {
        /* pre-138 list */
      }
      const ids = all.filter((id) => v.includes(id) || !known.includes(id));
      if (ids.length) return ids;
    }
  } catch {
    /* default */
  }
  return all;
}

export function writeColumns(ids: ColumnId[]): void {
  safeSet(COLUMNS_KEY, JSON.stringify(ids));
  safeSet(COLUMNS_KNOWN_KEY, JSON.stringify(COLUMNS.map((c) => c.id)));
}

/** The smallest width (px) the table needs for these columns: every column at its minimum plus the row padding. Header and rows both use it. */
export function gridMinWidth(ids: ColumnId[]): number {
  const px = (w: string) => parseInt(/^(?:minmax\()?(\d+)px/.exec(w)?.[1] ?? '100', 10);
  return 34 + 60 + 20 + COLUMNS.filter((c) => ids.includes(c.id)).reduce((n, c) => n + px(c.width), 0);
}

/** CSS grid columns for the table: the checkbox, the chosen columns, and the actions. */
export function gridTemplate(ids: ColumnId[]): string {
  return ['34px', ...COLUMNS.filter((c) => ids.includes(c.id)).map((c) => c.width), '60px'].join(' ');
}

// ---- IN11: remembered sort and filter ------------------------------------------------------------------------------------

export type GroupBy = 'none' | 'set' | 'character';

export interface InventoryViewState {
  filter: InventoryFilter;
  sortKey: string;
  sortDir: 'asc' | 'desc';
  potFor: string;
  dupesOnly: boolean;
  groupBy: GroupBy;
  tint: 'off' | 'grade' | 'lock';
}

export function defaultViewState(): InventoryViewState {
  return { filter: emptyFilter(), sortKey: 'updated', sortDir: 'desc', potFor: '', dupesOnly: false, groupBy: 'none', tint: 'off' };
}

/** What the page remembered on this PC, merged over the defaults so a layout from an older version never breaks the page. */
export function readViewState(): InventoryViewState {
  const d = defaultViewState();
  try {
    const v = JSON.parse(safeGet(VIEW_STATE_KEY) ?? 'null') as Partial<InventoryViewState> | null;
    if (!v || typeof v !== 'object') return d;
    const filter = { ...d.filter };
    if (v.filter && typeof v.filter === 'object') {
      const saved = v.filter as unknown as Record<string, unknown>;
      const target = filter as unknown as Record<string, unknown>;
      for (const k of Object.keys(d.filter)) {
        const val = saved[k];
        const def = (d.filter as unknown as Record<string, unknown>)[k];
        const ok = Array.isArray(def) ? Array.isArray(val) : def === null ? val === null || typeof val === 'number' || typeof val === 'string' : typeof val === typeof def;
        if (ok) target[k] = val;
      }
    }
    return {
      filter,
      sortKey: typeof v.sortKey === 'string' ? v.sortKey : d.sortKey,
      sortDir: v.sortDir === 'asc' ? 'asc' : 'desc',
      potFor: typeof v.potFor === 'string' ? v.potFor : d.potFor,
      dupesOnly: v.dupesOnly === true,
      groupBy: v.groupBy === 'set' || v.groupBy === 'character' ? v.groupBy : 'none',
      tint: v.tint === 'grade' || v.tint === 'lock' ? v.tint : 'off',
    };
  } catch {
    return d;
  }
}

export function writeViewState(s: InventoryViewState): void {
  safeSet(VIEW_STATE_KEY, JSON.stringify(s));
}

// ---- IN1 / IN11: group headers -------------------------------------------------------------------------------------------

export type TableRow = { kind: 'header'; key: string; label: string; count: number; setId?: string; characterId?: string } | { kind: 'item'; f: Fragment };

/**
 * The list with group headers (a set, or the character each piece suits best) and their counts. Groups are in name order; the
 * pieces keep the order of `list` inside a group. Pieces no character suits come last ("No fit").
 */
export function groupRows(gd: Pick<GameData, 'setById' | 'characterById'>, list: Fragment[], by: GroupBy, bestFor: (f: Fragment) => PotentialSummary): TableRow[] {
  if (by === 'none') return list.map((f) => ({ kind: 'item', f }));
  const groups = new Map<string, { label: string; setId?: string; characterId?: string; items: Fragment[] }>();
  for (const f of list) {
    let key: string;
    let label: string;
    let extra: { setId?: string; characterId?: string } = {};
    if (by === 'set') {
      key = f.setId;
      label = gd.setById[f.setId]?.name ?? f.setId;
      extra = { setId: f.setId };
    } else {
      const cid = bestFor(f).characterId;
      key = cid ?? '~none';
      label = cid ? gd.characterById[cid]?.name ?? cid : 'No fit';
      if (cid) extra = { characterId: cid };
    }
    const g = groups.get(key) ?? { label, ...extra, items: [] };
    g.items.push(f);
    groups.set(key, g);
  }
  const ordered = [...groups.entries()].sort((a, b) => (a[0] === '~none' ? 1 : b[0] === '~none' ? -1 : a[1].label.localeCompare(b[1].label)));
  return ordered.flatMap(([key, g]) => [{ kind: 'header' as const, key, label: g.label, count: g.items.length, setId: g.setId, characterId: g.characterId }, ...g.items.map((f) => ({ kind: 'item' as const, f }))]);
}

// ---- IN6: against the worn piece -----------------------------------------------------------------------------------------

export interface VsWorn {
  characterId: string;
  /** Average potential of this piece and of the worn one, for that character. */
  mine: number;
  worn: number;
  wornPiece: Fragment;
  verdict: 'better' | 'worse' | 'same';
}

/**
 * For a piece nobody wears: the piece the character it suits best wears in that slot, and which of the two has the higher average
 * potential for that character (the same measure as the Fragment Potential column; set effects are not counted). Null when the
 * piece is worn, suits nobody, or that character wears nothing in the slot.
 */
export function vsWorn(f: Fragment, inventory: Fragment[], best: PotentialSummary, scoreFor: (characterId: string, f: Fragment) => PiecePotential | null, wornBy?: Map<string, Partial<Record<SlotId, Fragment>>>): VsWorn | null {
  if (f.equippedBy || !best.characterId) return null;
  const cid = best.characterId;
  const worn = wornBy ? wornBy.get(cid)?.[f.slot] : inventory.find((x) => x.equippedBy === cid && x.slot === f.slot);
  if (!worn) return null;
  const a = scoreFor(cid, f);
  const b = scoreFor(cid, worn);
  if (!a || !b) return null;
  const d = a.average - b.average;
  return { characterId: cid, mine: a.average, worn: b.average, wornPiece: worn, verdict: Math.abs(d) < 0.5 ? 'same' : d > 0 ? 'better' : 'worse' };
}

/** Who wears what, by character and slot (for vsWorn on a long list). */
export function wornIndex(inventory: Fragment[]): Map<string, Partial<Record<SlotId, Fragment>>> {
  const out = new Map<string, Partial<Record<SlotId, Fragment>>>();
  for (const f of inventory) {
    if (!f.equippedBy) continue;
    const m = out.get(f.equippedBy) ?? {};
    m[f.slot] = f;
    out.set(f.equippedBy, m);
  }
  return out;
}

// ---- IN9: upgrade potential ----------------------------------------------------------------------------------------------

/** A legendary piece below max level that is worth upgrading by the "Enhance" preset's rule (potential average at least 55). */
export function worthUpgrading(gd: Pick<GameData, 'rarityById'>, f: Fragment, average: number): boolean {
  return f.rarity === 'legendary' && f.level < gd.rarityById.legendary.maxLevel && average >= UPGRADE_MIN_POTENTIAL;
}

// ---- IN1: tint -----------------------------------------------------------------------------------------------------------

/** The piece's general grade as a CSS class suffix (sss, ss, s, a ... f), or null when it has none. */
export function gradeClass(gd: GameData, f: Fragment): PieceRank | null {
  return pieceRank(gd, f)?.rank ?? null;
}

// ---- IN4: active filter summary ------------------------------------------------------------------------------------------

export interface ActiveFilterChip {
  key: string;
  label: string;
}

/** One chip per active condition of the filter, for the summary line above the list. */
export function filterChips(gd: GameData, f: InventoryFilter, extra: { dupesOnly?: boolean; warningsOnly?: boolean } = {}): ActiveFilterChip[] {
  const out: ActiveFilterChip[] = [];
  if (f.text.trim()) out.push({ key: 'text', label: `"${f.text.trim()}"` });
  if (f.slots.length) out.push({ key: 'slots', label: `Slot ${f.slots.map((s) => gd.slotById[s]?.numeral ?? s).join(', ')}` });
  if (f.sets.length) out.push({ key: 'sets', label: f.sets.map((s) => gd.setById[s]?.name ?? s).join(', ') });
  if (f.mainStats.length) out.push({ key: 'mainStats', label: `Main: ${f.mainStats.map((s) => gd.statById[s]?.label ?? s).join(', ')}` });
  if (f.substats.length) out.push({ key: 'substats', label: `Sub: ${f.substats.map((s) => gd.statById[s]?.label ?? s).join(', ')}` });
  if (f.rarities.length) out.push({ key: 'rarities', label: f.rarities.map((r) => gd.rarityById[r]?.name ?? r).join(', ') });
  if (f.minLevel !== null || f.maxLevel !== null) out.push({ key: 'level', label: `Level ${f.minLevel ?? '0'}-${f.maxLevel ?? 'max'}` });
  if (f.lock !== 'any') out.push({ key: 'lock', label: f.lock === 'locked' ? 'Locked' : 'Unlocked' });
  if (f.assignment !== 'any') out.push({ key: 'assignment', label: f.assignment === 'equipped' ? 'Equipped' : f.assignment === 'unequipped' ? 'Free' : 'Reserved' });
  if (f.equippedBy) out.push({ key: 'equippedBy', label: `Worn by ${gd.characterById[f.equippedBy]?.name ?? f.equippedBy}` });
  if (f.favoritesOnly) out.push({ key: 'favoritesOnly', label: 'Favorites' });
  if (f.tags.length) out.push({ key: 'tags', label: `Tag ${f.tags.join(', ')}` });
  if (f.minRollQuality !== null) out.push({ key: 'minRollQuality', label: `Roll quality ≥ ${f.minRollQuality}` });
  if (f.minPotential !== null) out.push({ key: 'minPotential', label: `Potential ≥ ${f.minPotential}` });
  if (f.maxPotential !== null) out.push({ key: 'maxPotential', label: `Best case ≤ ${f.maxPotential}` });
  if (extra.dupesOnly) out.push({ key: 'dupesOnly', label: 'Identical stats' });
  if (extra.warningsOnly) out.push({ key: 'warningsOnly', label: 'Values to check' });
  return out;
}

/** The filter with one chip's condition cleared. */
export function clearChip(f: InventoryFilter, key: string): InventoryFilter {
  const e = emptyFilter();
  if (key === 'level') return { ...f, minLevel: null, maxLevel: null };
  if (key in e) return { ...f, [key]: (e as unknown as Record<string, unknown>)[key] };
  return f;
}
