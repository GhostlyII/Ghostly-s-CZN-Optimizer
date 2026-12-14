import { checkConstraints, conditionalFromSets, makeEvaluator, NO_CONDITIONAL } from '../calc/objectives';
import { computeBuildStats } from '../calc/stats';
import type { GameData } from '../gameData';
import type { Fragment, SlotId } from '../types';
import { meetsSetRequirement } from './setRules';
import { SEARCH_ORDER, type SearchRequest } from './types';

/**
 * Reference implementation: enumerate every combination and score it through the same code path
 * the UI uses (computeBuildStats + conditionalFromSets). Used by tests to verify the branch-and-bound
 * search, and only practical for small inventories.
 */
export function bruteForceTopN(gd: GameData, req: SearchRequest, inventory: Fragment[]): { score: number; itemIds: Partial<Record<SlotId, string>> }[] {
  const byId = new Map(inventory.map((f) => [f.id, f]));
  const slots = SEARCH_ORDER.map((s) => {
    const list = req.candidates.filter((c) => c.slot === s).map((c) => byId.get(c.id)!);
    if (list.length === 0 && req.emptySlotsAllowed.includes(s)) return [null];
    return list;
  });
  const ev = makeEvaluator(req.formulas, req.prepared, req.objective);
  const out: { score: number; itemIds: Partial<Record<SlotId, string>> }[] = [];
  const pick: (Fragment | null)[] = [];
  const rec = (d: number) => {
    if (d === SEARCH_ORDER.length) {
      const frags = pick.filter((x): x is Fragment => x !== null);
      const stats = computeBuildStats(gd, req.prepared, frags);
      if (!meetsSetRequirement(req.setRequirement, stats.sets.counts, (id) => gd.setById[id]?.pieces, req.prepared.stacking)) return;
      const cons = checkConstraints(stats.finals, req.constraints, stats.screenFinals);
      if (!req.softConstraints && !cons.ok) return;
      const cond = conditionalFromSets(stats.sets.active, req.objective);
      let score = ev.score(stats.finals, cond);
      if (req.softConstraints) score -= 1e6 * (1 + Math.abs(ev.score(ev.baseline, NO_CONDITIONAL))) * cons.shortfall;
      const itemIds: Partial<Record<SlotId, string>> = {};
      for (const f of frags) itemIds[f.slot] = f.id;
      out.push({ score, itemIds });
      return;
    }
    for (const f of slots[d]) {
      pick.push(f);
      rec(d + 1);
      pick.pop();
    }
  };
  rec(0);
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, req.topN);
}
