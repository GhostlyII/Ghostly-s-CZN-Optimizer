/**
 * Account-wide optimization: choose one build per character so that no Memory Fragment is used twice.
 *
 * Input: for each character (in priority order) its exact top-K builds from the single-character search.
 * Scores are normalised per character (best build = 1.0) and weighted by priority, then an exact
 * branch-and-bound picks the non-conflicting combination with the highest weighted total.
 *
 * Optimality certificate: if every per-character list is a proven top-K, the combination found is the
 * global optimum whenever its total >= max over characters c of
 *   w_c * (K-th normalised score of c) + sum over the other characters d of w_d * 1.0
 * because any solution that uses a build outside c's list can score at most that much.
 */

export interface MemberBuild {
  score: number;
  itemIds: string[];
}

export interface AccountMember {
  characterId: string;
  weight: number;
  /** Candidate builds, best first. May contain extra builds added by later "repair" searches. */
  builds: MemberBuild[];
  /** True when the per-character search finished (its list is the exact top-K). */
  proven: boolean;
  /** True when fewer than K feasible builds exist, so the list contains every feasible build. */
  exhaustive: boolean;
  /**
   * Highest score any build NOT in `builds` can have (the K-th score of the exact top-K search).
   * Defaults to the last build's score. Needed because repair searches append lower-ranked builds.
   */
  threshold?: number;
}

export interface AccountPlan {
  /** Chosen build index per member (same order as input), or null if the member gets nothing. */
  picks: (number | null)[];
  normalized: (number | null)[];
  total: number;
  maxPossible: number;
  status: 'complete' | 'time-limit' | 'infeasible';
  proven: boolean;
  explanation: string;
  nodes: number;
}

export function normalizedScores(m: AccountMember): number[] {
  const best = m.builds[0]?.score ?? 0;
  if (!(best > 0)) return m.builds.map((_, i) => (i === 0 ? 1 : 0.999 ** i));
  return m.builds.map((b) => Math.max(0, b.score / best));
}

export function combineBuilds(members: AccountMember[], opts: { allowUnassigned: boolean; timeMs: number }): AccountPlan {
  const start = Date.now();
  const norm = members.map(normalizedScores);
  const n = members.length;
  let best = -Infinity;
  let bestPicks: (number | null)[] = new Array(n).fill(null);
  let nodes = 0;
  let timedOut = false;
  const used = new Map<string, number>();
  const picks: (number | null)[] = new Array(n).fill(null);

  const disjoint = (b: MemberBuild) => b.itemIds.every((id) => !used.has(id));
  const take = (b: MemberBuild) => b.itemIds.forEach((id) => used.set(id, (used.get(id) ?? 0) + 1));
  const release = (b: MemberBuild) =>
    b.itemIds.forEach((id) => {
      const c = (used.get(id) ?? 1) - 1;
      if (c <= 0) used.delete(id);
      else used.set(id, c);
    });

  // Optimistic value of the remaining members: each takes its best build that is still free.
  const optimistic = (from: number): number => {
    let s = 0;
    for (let j = from; j < n; j++) {
      const m = members[j];
      let v = 0;
      for (let b = 0; b < m.builds.length; b++) {
        if (disjoint(m.builds[b])) {
          v = norm[j][b];
          break;
        }
      }
      s += m.weight * v;
    }
    return s;
  };

  const rec = (j: number, total: number): void => {
    if (timedOut) return;
    if (++nodes % 2048 === 0 && Date.now() - start > opts.timeMs) {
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
    const m = members[j];
    for (let b = 0; b < m.builds.length; b++) {
      const build = m.builds[b];
      if (!disjoint(build)) continue;
      take(build);
      picks[j] = b;
      rec(j + 1, total + m.weight * norm[j][b]);
      picks[j] = null;
      release(build);
      if (timedOut) return;
    }
    if (opts.allowUnassigned) {
      picks[j] = null;
      rec(j + 1, total);
    }
  };
  rec(0, 0);

  const maxPossible = members.reduce((s, m) => s + m.weight, 0);
  if (best === -Infinity) {
    return {
      picks: new Array(n).fill(null),
      normalized: new Array(n).fill(null),
      total: 0,
      maxPossible,
      status: timedOut ? 'time-limit' : 'infeasible',
      proven: false,
      explanation: timedOut
        ? 'The combination search ran out of time before finding a conflict-free assignment.'
        : 'No conflict-free assignment exists among the candidate builds. Allow characters to be left without a build, or request more builds per character.',
      nodes,
    };
  }

  let proven = !timedOut && members.every((m) => m.proven);
  let explanation = '';
  if (timedOut) {
    explanation = 'Best combination found before the time limit; not proven optimal.';
  } else if (!members.every((m) => m.proven)) {
    explanation = 'At least one character search hit its time limit, so its candidate list may be incomplete. The combination is the best among the builds that were found.';
  } else {
    let worstCase = -Infinity;
    members.forEach((m, c) => {
      if (m.exhaustive || m.builds.length === 0) return;
      const best = m.builds[0].score;
      const thresholdScore = m.threshold ?? m.builds[m.builds.length - 1].score;
      const kth = best > 0 ? Math.max(0, thresholdScore / best) : norm[c][m.builds.length - 1];
      const others = members.reduce((s, d, i) => (i === c ? s : s + d.weight), 0);
      worstCase = Math.max(worstCase, m.weight * kth + others);
    });
    if (worstCase === -Infinity || best >= worstCase - 1e-12) {
      explanation = 'Proven globally optimal: no combination using builds outside the candidate lists could score higher.';
    } else {
      proven = false;
      explanation = `Best conflict-free combination among each character's top ${Math.max(...members.map((m) => m.builds.length))} builds. A combination using lower-ranked builds could in theory score up to ${worstCase.toFixed(3)} (found ${best.toFixed(3)}); request more builds per character to tighten this.`;
    }
  }
  return {
    picks: bestPicks,
    normalized: bestPicks.map((p, i) => (p === null ? null : norm[i][p])),
    total: best,
    maxPossible,
    status: timedOut ? 'time-limit' : 'complete',
    proven,
    explanation,
    nodes,
  };
}

/** Simple priority-order assignment: each character takes its best build that is still free. Fast, not optimal. */
export function greedyCombine(members: AccountMember[]): AccountPlan {
  const norm = members.map(normalizedScores);
  const used = new Set<string>();
  const picks: (number | null)[] = members.map((m) => {
    const idx = m.builds.findIndex((b) => b.itemIds.every((id) => !used.has(id)));
    if (idx >= 0) m.builds[idx].itemIds.forEach((id) => used.add(id));
    return idx >= 0 ? idx : null;
  });
  const total = picks.reduce<number>((s, p, i) => s + (p === null ? 0 : members[i].weight * norm[i][p]), 0);
  return {
    picks,
    normalized: picks.map((p, i) => (p === null ? null : norm[i][p])),
    total,
    maxPossible: members.reduce((s, m) => s + m.weight, 0),
    status: 'complete',
    proven: false,
    explanation: 'Greedy priority order: each character took its best remaining build. Fast, but a different split of pieces might score higher overall.',
    nodes: members.length,
  };
}
