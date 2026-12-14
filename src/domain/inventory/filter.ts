import type { GameData } from '../gameData';
import { critValue } from '../calc/critValue';
import { rollQuality } from '../calc/rolls';
import type { Fragment, InventoryFilter, StatId } from '../types';

export function emptyFilter(): InventoryFilter {
  return {
    text: '',
    slots: [],
    sets: [],
    mainStats: [],
    substats: [],
    rarities: [],
    minLevel: null,
    maxLevel: null,
    lock: 'any',
    assignment: 'any',
    equippedBy: null,
    favoritesOnly: false,
    tags: [],
    minRollQuality: null,
    minPotential: null,
    maxPotential: null,
  };
}

/** Potential numbers the filter and sort use (see calc/potential). */
export interface PotentialLike {
  now: number;
  average: number;
  best: number;
}

export function isFilterActive(f: InventoryFilter): boolean {
  const e = emptyFilter();
  return JSON.stringify({ ...f, text: f.text.trim() }) !== JSON.stringify(e);
}

export function searchText(gd: GameData, f: Fragment): string {
  return [
    gd.setById[f.setId]?.name ?? f.setId,
    gd.slotById[f.slot].name,
    gd.slotById[f.slot].numeral,
    gd.rarityById[f.rarity].name,
    gd.statById[f.mainStat.stat].label,
    gd.statById[f.mainStat.stat].longLabel,
    ...f.substats.flatMap((s) => [gd.statById[s.stat].label, gd.statById[s.stat].longLabel]),
    f.equippedBy ? gd.characterById[f.equippedBy]?.name ?? '' : '',
    f.reservedFor ? gd.characterById[f.reservedFor]?.name ?? '' : '',
    ...f.tags,
    f.notes,
    `+${f.level}`,
  ]
    .join(' ')
    .toLowerCase();
}

/** `potential` scores a piece for the characters chosen in the UI; the potential limits are ignored without it. */
export function applyFilter(gd: GameData, inventory: Fragment[], flt: InventoryFilter, potential?: (f: Fragment) => PotentialLike): Fragment[] {
  const words = flt.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return inventory.filter((f) => {
    if (flt.slots.length && !flt.slots.includes(f.slot)) return false;
    if (flt.sets.length && !flt.sets.includes(f.setId)) return false;
    if (flt.mainStats.length && !flt.mainStats.includes(f.mainStat.stat)) return false;
    if (flt.substats.length && !flt.substats.every((s) => f.substats.some((x) => x.stat === s))) return false;
    if (flt.rarities.length && !flt.rarities.includes(f.rarity)) return false;
    if (flt.minLevel !== null && f.level < flt.minLevel) return false;
    if (flt.maxLevel !== null && f.level > flt.maxLevel) return false;
    if (flt.lock === 'locked' && !f.locked) return false;
    if (flt.lock === 'unlocked' && f.locked) return false;
    if (flt.assignment === 'equipped' && !f.equippedBy) return false;
    if (flt.assignment === 'unequipped' && f.equippedBy) return false;
    if (flt.assignment === 'reserved' && !f.reservedFor) return false;
    if (flt.equippedBy && f.equippedBy !== flt.equippedBy) return false;
    if (flt.favoritesOnly && !f.favorite) return false;
    if (flt.tags.length && !flt.tags.every((t) => f.tags.includes(t))) return false;
    if (flt.minRollQuality !== null) {
      const rq = rollQuality(gd, f).score;
      if (rq === null || rq < flt.minRollQuality) return false;
    }
    if (potential && (flt.minPotential !== null || flt.maxPotential !== null)) {
      const p = potential(f);
      if (flt.minPotential !== null && p.average < flt.minPotential) return false;
      if (flt.maxPotential !== null && p.best > flt.maxPotential) return false;
    }
    if (words.length) {
      const hay = searchText(gd, f);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export type SortKey = 'updated' | 'created' | 'level' | 'rarity' | 'main' | 'set' | 'slot' | 'potNow' | 'potAvg' | 'potMax' | 'rq' | 'grade' | 'cv' | `sub:${StatId}`;

const RARITY_ORDER = { uncommon: 0, rare: 1, legendary: 2 } as const;
const SLOT_ORDER = { shock: 0, suppression: 1, denial: 2, ideal: 3, desire: 4, imagination: 5 } as const;

export function sortFragments(gd: GameData, list: Fragment[], key: SortKey, dir: 'asc' | 'desc', potential?: (f: Fragment) => PotentialLike, gradePercent?: (f: Fragment) => number | null): Fragment[] {
  const sign = dir === 'asc' ? 1 : -1;
  const val = (f: Fragment): number | string => {
    switch (key) {
      case 'updated':
        return f.updatedAt;
      case 'created':
        return f.createdAt;
      case 'level':
        return f.level * 10 + RARITY_ORDER[f.rarity];
      case 'rarity':
        return RARITY_ORDER[f.rarity] * 10 + f.level;
      case 'main':
        return f.mainStat.value;
      case 'set':
        return gd.setById[f.setId]?.name ?? f.setId;
      case 'slot':
        return SLOT_ORDER[f.slot];
      case 'potNow':
        return potential ? potential(f).now : 0;
      case 'potAvg':
        return potential ? potential(f).average * 1000 + potential(f).best : 0;
      case 'potMax':
        return potential ? potential(f).best * 1000 + potential(f).average : 0;
      case 'grade':
        return gradePercent?.(f) ?? -1;
      case 'rq':
        return rollQuality(gd, f).score ?? -1;
      case 'cv':
        return critValue(f).cv;
      default: {
        const stat = key.slice(4) as StatId;
        return f.substats.find((s) => s.stat === stat)?.value ?? (f.mainStat.stat === stat ? f.mainStat.value : -1);
      }
    }
  };
  return list
    .map((f) => ({ f, v: val(f) }))
    .sort((a, b) => {
      if (a.v < b.v) return -1 * sign;
      if (a.v > b.v) return 1 * sign;
      return a.f.id < b.f.id ? -1 : a.f.id > b.f.id ? 1 : 0;
    })
    .map((x) => x.f);
}
