import type { GameData } from '../gameData';
import type { Fragment, Loadout } from '../types';
import type { PotentialSummary } from '../calc/potential';
import type { TableRow } from './pageInsights';

/**
 * Round 2026-11-27, lane B (Inventory): pure helpers for the "upgrade gain" sort (Q27), the "reserved for" grouping (Q23),
 * the "pieces no build uses" view (Q25) and "saved builds that use this piece" (Q26). Nothing here changes saved data.
 */

/** What the remaining upgrades are expected to add to a piece's potential: the average after upgrades minus the potential now. Display only. */
export function upgradeGain(p: Pick<PotentialSummary, 'now' | 'average'>): number {
  return Math.max(0, p.average - p.now);
}

/** Sorts a copy of `list` by upgrade gain (ties keep a stable id order). */
export function sortByUpgradeGain(list: Fragment[], potential: (f: Fragment) => Pick<PotentialSummary, 'now' | 'average'>, dir: 'asc' | 'desc'): Fragment[] {
  const sign = dir === 'asc' ? 1 : -1;
  return list
    .map((f) => ({ f, v: upgradeGain(potential(f)) }))
    .sort((a, b) => (a.v - b.v) * sign || (a.f.id < b.f.id ? -1 : a.f.id > b.f.id ? 1 : 0))
    .map((x) => x.f);
}

/** Saved builds (of any character) that list this piece in one of their slots. */
export function savedBuildsUsing(loadouts: Loadout[], pieceId: string): Loadout[] {
  return loadouts.filter((l) => Object.values(l.slots).includes(pieceId));
}

/**
 * Ids of the pieces no build uses (Q25, the owner 2026-11-26): not equipped by anyone, in no saved build and not reserved for a
 * character. Optimizer results are NOT counted as "used".
 */
export function unusedPieceIds(inventory: Fragment[], loadouts: Loadout[]): Set<string> {
  const inBuild = new Set<string>();
  for (const l of loadouts) for (const id of Object.values(l.slots)) if (id) inBuild.add(id);
  return new Set(inventory.filter((f) => !f.equippedBy && !f.reservedFor && !inBuild.has(f.id)).map((f) => f.id));
}

/** The list with group headers by the character each piece is reserved for (Q23); pieces reserved for nobody come last. */
export function groupByReserved(gd: Pick<GameData, 'characterById'>, list: Fragment[]): TableRow[] {
  const groups = new Map<string, Fragment[]>();
  for (const f of list) {
    const key = f.reservedFor ?? '~none';
    const g = groups.get(key);
    if (g) g.push(f);
    else groups.set(key, [f]);
  }
  const nameOf = (key: string) => (key === '~none' ? 'Not reserved' : gd.characterById[key]?.name ?? key);
  const ordered = [...groups.entries()].sort((a, b) => (a[0] === '~none' ? 1 : b[0] === '~none' ? -1 : nameOf(a[0]).localeCompare(nameOf(b[0]))));
  return ordered.flatMap(([key, items]) => [
    { kind: 'header' as const, key, label: nameOf(key), count: items.length, characterId: key === '~none' || !gd.characterById[key] ? undefined : key },
    ...items.map((f) => ({ kind: 'item' as const, f })),
  ]);
}
