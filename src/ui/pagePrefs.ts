import { useCallback, useEffect, useState } from 'react';

/**
 * Small per-PC display choices for the Dashboard, Characters and Fragment Analysis pages (page suggestions DB8, DB12, CH4, CH12, AS8; 2026-11-23).
 * They live in this browser's local storage, like the Characters view mode: they are not part of the account, never change a score and
 * every read and write is guarded (storage can be blocked).
 */

export function readPref<T>(key: string, fallback: T, valid?: (v: unknown) => v is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const v = JSON.parse(raw) as unknown;
    return valid ? (valid(v) ? v : fallback) : (v as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* not remembered */
  }
}

// ---- Dashboard layout (DB12) ----

export const DASH_WIDGETS = ['top', 'tiles', 'worth', 'next', 'relics', 'characters', 'sets', 'activity'] as const;
export type DashWidget = (typeof DASH_WIDGETS)[number];
export const DASH_WIDGET_LABEL: Record<DashWidget, string> = {
  top: 'Best-built characters',
  tiles: 'Totals',
  worth: 'Worth investing in',
  next: 'Do next',
  relics: 'Suggested relics',
  characters: 'Characters',
  sets: 'Fragments by set and slot',
  activity: 'Recent activity',
};
/** Widgets drawn side by side (two columns when the window is wide). */
export const DASH_HALF: DashWidget[] = ['worth', 'next', 'relics', 'characters', 'sets', 'activity'];

export interface DashLayout {
  order: DashWidget[];
  hidden: DashWidget[];
}

/** Any saved value becomes a valid layout: unknown ids drop out, widgets added later are appended in their default place. */
export function normalizeLayout(raw: unknown): DashLayout {
  const o = (raw ?? {}) as { order?: unknown; hidden?: unknown };
  const known = new Set<string>(DASH_WIDGETS);
  const order = (Array.isArray(o.order) ? o.order : []).filter((x): x is DashWidget => typeof x === 'string' && known.has(x));
  const seen = new Set<string>();
  const uniq = order.filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
  for (const w of DASH_WIDGETS) {
    if (seen.has(w)) continue;
    // "Worth investing in" (split off Best-built characters, 2026-12-11) sits next to "Do next" for a layout saved before.
    const at = w === 'worth' ? uniq.indexOf('next') : -1;
    if (at >= 0) uniq.splice(at, 0, w);
    else uniq.push(w);
  }
  const hidden = (Array.isArray(o.hidden) ? o.hidden : []).filter((x): x is DashWidget => typeof x === 'string' && known.has(x));
  return { order: uniq, hidden: [...new Set(hidden)] };
}

export const DASH_LAYOUT_KEY = 'czno.dashboardLayout';
export const readLayout = (): DashLayout => normalizeLayout(readPref<unknown>(DASH_LAYOUT_KEY, null));
export const writeLayout = (l: DashLayout) => writePref(DASH_LAYOUT_KEY, l);

export function moveWidget(order: DashWidget[], id: DashWidget, dir: -1 | 1): DashWidget[] {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** The visible widgets in order, with consecutive side-by-side ones grouped into one row. */
export function layoutGroups(layout: DashLayout): DashWidget[][] {
  const groups: DashWidget[][] = [];
  for (const id of layout.order) {
    if (layout.hidden.includes(id)) continue;
    const last = groups[groups.length - 1];
    if (DASH_HALF.includes(id) && last && DASH_HALF.includes(last[0])) last.push(id);
    else groups.push([id]);
  }
  return groups;
}

// ---- Build rank change since the last session (DB8) ----

export interface RankSnapshot {
  at: string;
  ranks: Record<string, number>;
}
/** Saved per profile: another profile (or a new empty one) never compares against these ranks. The old unscoped key is dropped. */
const RANKS_KEY = 'czno.dashboardRanks';
const rankKey = (profileId: string) => `${RANKS_KEY}.${profileId}`;
const baselines = new Map<string, RankSnapshot | null>();

/** The ranks saved at the end of the previous run of the app for this profile (read once per run, so they do not move while it is open). Null when this profile has none yet. */
export function rankBaseline(profileId: string): RankSnapshot | null {
  if (!baselines.has(profileId)) {
    try {
      localStorage.removeItem(RANKS_KEY);
    } catch {
      /* nothing saved */
    }
    baselines.set(profileId, readPref<RankSnapshot | null>(rankKey(profileId), null, (v): v is RankSnapshot | null => v === null || (typeof v === 'object' && !!v && typeof (v as RankSnapshot).ranks === 'object')));
  }
  return baselines.get(profileId) ?? null;
}
/** Remembers the current ranks of this profile for the next run. */
export function saveRankSnapshot(profileId: string, ranks: Record<string, number>): void {
  if (Object.keys(ranks).length) writePref(rankKey(profileId), { at: new Date().toISOString(), ranks } satisfies RankSnapshot);
}
/** Tests only: forget the per-run baselines. */
export function resetRankBaseline(): void {
  baselines.clear();
}

/** Fired by "Reset this page" (quick search): pages that listen put their filters and tabs back to the defaults. */
export const RESET_PAGE_EVENT = 'czno:reset-page';
export function resetCurrentPage(): void {
  window.dispatchEvent(new Event(RESET_PAGE_EVENT));
}
export function useResetPage(fn: () => void): void {
  useEffect(() => {
    window.addEventListener(RESET_PAGE_EVENT, fn);
    return () => window.removeEventListener(RESET_PAGE_EVENT, fn);
  }, [fn]);
}

/** Q1: like useState, but remembered on this PC under `key` (a bad or missing stored value gives the initial one) and put back by "Reset this page". */
export function useRemembered<T>(key: string, initial: T, valid?: (v: unknown) => v is T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => readPref<T>(key, initial, valid));
  const set = useCallback((v: T) => { setValue(v); writePref(key, v); }, [key]);
  useResetPage(useCallback(() => { setValue(initial); writePref(key, initial); }, [key, initial]));
  return [value, set];
}
