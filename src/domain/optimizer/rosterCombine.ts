import type { SlotId } from '../types';
import type { BuildRank } from '../calc/buildRank';

/**
 * Optimize roster's combination step (see roster.ts), kept free of game data so it can run in the
 * optimizer worker: one build per character, no piece used twice, the highest total value.
 */

/** Meeting a character's required stat goals outweighs any amount of score (the required goals are the guides' requirements). Optional goals never count here; they only change the grade. */
export const ROSTER_TIER_TARGETS = 1e3;
const KEEP_BONUS = 1e-4;

/** Priority weight of the i-th character (0 = top): each step down counts 0.6 as much. */
export function priorityWeight(i: number): number {
  return 0.6 ** i;
}

export interface RosterBuild {
  /** Fragment id per slot. */
  slots: Partial<Record<SlotId, string>>;
  rank: BuildRank;
  /** Pieces this character already wears in this build. */
  kept: number;
}

export interface RosterMember {
  characterId: string;
  builds: RosterBuild[];
}

/** A or better: 80% with the required stat goals met (a missed one holds the grade at B+). */
export function reachesA(r: BuildRank): boolean {
  return r.pieces > 0 && r.percent >= 80 && r.unmetRequired.length === 0;
}

/** S or better: 90% with every enabled target met (a missed target holds the grade at A). */
export function reachesS(r: BuildRank): boolean {
  return r.pieces > 0 && r.percent >= 90 && r.targetsMet;
}

/** Required goals met (with at least one piece worn) first, then priority-weighted damage, then a tiny bonus for pieces already worn. Optional goals are not part of it. */
export function rosterValue(b: RosterBuild, index: number): number {
  return (b.rank.pieces > 0 && b.rank.unmetRequired.length === 0 ? ROSTER_TIER_TARGETS : 0) + (priorityWeight(index) * b.rank.damagePercent) / 100 + KEEP_BONUS * b.kept;
}

export interface RosterCombination {
  /** Chosen build index per member, or null (no build from the plan). */
  picks: (number | null)[];
  value: number;
  status: 'complete' | 'time-limit';
  nodes: number;
}

/** Exact branch-and-bound over the members' build lists (members in priority order). */
export function combineRoster(members: RosterMember[], timeMs: number): RosterCombination {
  const start = Date.now();
  const n = members.length;
  // Each list best value first, so the first free build is the best one still possible.
  const lists = members.map((m, i) =>
    m.builds
      .map((b, idx) => ({ idx, ids: Object.values(b.slots).filter((x): x is string => !!x), value: rosterValue(b, i) }))
      .sort((a, b) => b.value - a.value),
  );
  const used = new Set<string>();
  const picks: (number | null)[] = new Array(n).fill(null);
  let best = -Infinity;
  let bestPicks: (number | null)[] = [...picks];
  let nodes = 0;
  let timedOut = false;
  const free = (ids: string[]) => ids.every((id) => !used.has(id));
  const optimistic = (from: number) => {
    let s = 0;
    for (let j = from; j < n; j++) s += lists[j].find((b) => free(b.ids))?.value ?? 0;
    return s;
  };
  const rec = (j: number, total: number): void => {
    if (timedOut) return;
    if (++nodes % 1024 === 0 && Date.now() - start > timeMs) {
      timedOut = true;
      return;
    }
    if (j === n) {
      if (total > best + 1e-12) {
        best = total;
        bestPicks = [...picks];
      }
      return;
    }
    if (total + optimistic(j) <= best + 1e-12) return;
    for (const b of lists[j]) {
      if (!free(b.ids)) continue;
      b.ids.forEach((id) => used.add(id));
      picks[j] = b.idx;
      rec(j + 1, total + b.value);
      b.ids.forEach((id) => used.delete(id));
      picks[j] = null;
      if (timedOut) return;
    }
    rec(j + 1, total);
  };
  rec(0, 0);
  return { picks: bestPicks, value: best, status: timedOut ? 'time-limit' : 'complete', nodes };
}
