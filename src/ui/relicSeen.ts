/**
 * Relics page "New" badge memory (5.0.118): the ids of the pieces this PC has already shown. A piece is "New" only while it is in the live season
 * and has not been shown before; the badge stays for the rest of that visit and is gone on the next one. Storage may be missing or throw.
 */
const KEY = 'czno.relics.seenPieces';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const defaultStore = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function readSeenRelics(store: Store | null = defaultStore()): Set<string> {
  try {
    const raw = store?.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markRelicsSeen(ids: string[], store: Store | null = defaultStore()): void {
  if (!ids.length) return;
  try {
    const seen = readSeenRelics(store);
    let changed = false;
    for (const id of ids) if (!seen.has(id)) (seen.add(id), (changed = true));
    if (changed) store?.setItem(KEY, JSON.stringify([...seen]));
  } catch {
    /* storage unavailable: the badge simply shows again next time */
  }
}

/** Whether the "New" badge shows: live-season piece not shown before this visit. */
export function isRelicNew(item: { id: string; newInSeason: string | null }, liveSeason: string, seenBefore: Set<string>): boolean {
  return item.newInSeason === liveSeason && !seenBefore.has(item.id);
}
