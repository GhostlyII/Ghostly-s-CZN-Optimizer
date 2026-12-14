import { multiplicityFor } from '../calc/sets';
import type { GameData } from '../gameData';
import type { SetStacking, SlotId } from '../types';
import type { CandidateItem, SetOptionRequirement, SetRequirement } from './types';

/**
 * Set requirement rules, shared by the search, the brute-force reference and the explanations.
 *
 * - An option is met when the build has at least the named pieces of each of its sets (a set named
 *   twice needs both counts together) plus `flexPairs` further 2-piece set effects from any set
 *   (Sproot's "+ any 2pc").
 * - Unless `allowBroken` is set, every piece must also count toward an active set effect: no
 *   "broken" (rainbow) pieces, such as a lone piece or two pieces of a 4-piece set.
 */

/** Pieces each set needs for this option (a set named twice adds up). */
export function namedPieces(opt: SetOptionRequirement): Map<string, number> {
  const need = new Map<string, number>();
  for (const s of opt.sets) need.set(s.setId, (need.get(s.setId) ?? 0) + s.pieces);
  return need;
}

/** Pieces that count toward no set effect. Pieces of unknown sets are always broken. */
export function brokenPieces(counts: Record<string, number>, sizeOf: (setId: string) => number | undefined, stacking: SetStacking): number {
  let broken = 0;
  for (const [setId, c] of Object.entries(counts)) {
    if (!c) continue;
    const p = sizeOf(setId);
    broken += p ? c - multiplicityFor(c, p, stacking) * p : c;
  }
  return broken;
}

/** 2-piece set effects in the build beyond the ones the option names: what its "+ any 2pc" pairs can use. */
export function spareTwoPieceBonuses(opt: SetOptionRequirement, counts: Record<string, number>, sizeOf: (setId: string) => number | undefined, stacking: SetStacking): number {
  const named = namedPieces(opt);
  let spare = 0;
  for (const [setId, c] of Object.entries(counts)) {
    if (sizeOf(setId) !== 2) continue;
    spare += Math.max(0, multiplicityFor(c, 2, stacking) - Math.ceil((named.get(setId) ?? 0) / 2));
  }
  return spare;
}

export function optionMet(opt: SetOptionRequirement, counts: Record<string, number>, sizeOf: (setId: string) => number | undefined, stacking: SetStacking): boolean {
  for (const [setId, n] of namedPieces(opt)) if ((counts[setId] ?? 0) < n) return false;
  const flex = opt.flexPairs ?? 0;
  return flex === 0 || spareTwoPieceBonuses(opt, counts, sizeOf, stacking) >= flex;
}

/**
 * "Any sets" without broken pieces as ordinary options: one 4-piece set plus any 2-piece set effect (4+2), or three 2-piece set effects (2+2+2).
 * The search and the brute-force reference then treat it like every other option list.
 */
export function noBrokenAnyOptions(gd: Pick<GameData, 'sets'>): SetOptionRequirement[] {
  const four = gd.sets.filter((x) => x.pieces === 4).map((x) => ({ label: `${x.name} 4pc + any 2pc`, sets: [{ setId: x.id, pieces: 4 }], flexPairs: 1 }));
  return [...four, { label: 'any 2pc + any 2pc + any 2pc', sets: [], flexPairs: 3 }];
}

/** The requirement the search really uses: "Any sets" keeps every piece in a set effect when the player left "No broken sets" on (the toggle is on whenever the player picks Any sets; older saved settings without the field stay unconstrained). */
export function effectiveSetRequirement(gd: Pick<GameData, 'sets'>, req: SetRequirement): SetRequirement {
  if (req.mode === 'any' && req.noBroken === true) return { mode: 'options', options: noBrokenAnyOptions(gd), allowBroken: false };
  return req;
}

/** True when set counts satisfy the requirement. No options (or "any") means no requirement. */
export function meetsSetRequirement(req: SetRequirement, counts: Record<string, number>, sizeOf: (setId: string) => number | undefined, stacking: SetStacking): boolean {
  if (req.mode !== 'options' || req.options.length === 0) return true;
  if (!req.allowBroken && brokenPieces(counts, sizeOf, stacking) > 0) return false;
  return req.options.some((o) => optionMet(o, counts, sizeOf, stacking));
}

/** Slots an option fills: named pieces plus two per "+ any 2pc". */
export function optionSlots(opt: SetOptionRequirement): number {
  return opt.sets.reduce((n, s) => n + s.pieces, 0) + 2 * (opt.flexPairs ?? 0);
}

/** "Sanguine Thorn 4pc + Executioner's Tool 2pc + any 2pc". */
export function optionLabel(gd: GameData, opt: SetOptionRequirement): string {
  const parts = opt.sets.map((s) => `${gd.setById[s.setId]?.name ?? s.setId} ${s.pieces}pc`);
  for (let i = 0; i < (opt.flexPairs ?? 0); i++) parts.push('any 2pc');
  return parts.join(' + ');
}

const SLOT_ORDER: SlotId[] = ['shock', 'suppression', 'denial', 'ideal', 'desire', 'imagination'];

/**
 * Why no build has the required set effects, in words, from the eligible pieces alone (stat targets
 * are not considered here). One line per option.
 */
export function explainSetRequirement(gd: GameData, candidates: Pick<CandidateItem, 'slot' | 'setId'>[], req: SetRequirement): string[] {
  if (req.mode !== 'options' || req.options.length === 0) return [];
  const slotsWith = new Map<string, Set<SlotId>>();
  for (const c of candidates) {
    if (!slotsWith.has(c.setId)) slotsWith.set(c.setId, new Set());
    slotsWith.get(c.setId)!.add(c.slot);
  }
  const numerals = (slots: Iterable<SlotId>) => SLOT_ORDER.filter((s) => [...slots].includes(s)).map((s) => gd.slotById[s].numeral).join(', ');
  return req.options.map((opt, i) => {
    const name = `Option ${i + 1} (${optionLabel(gd, opt)})`;
    const short: string[] = [];
    for (const [setId, n] of namedPieces(opt)) {
      const have = slotsWith.get(setId) ?? new Set<SlotId>();
      if (have.size < n) short.push(`${gd.setById[setId]?.name ?? setId} needs ${n} different slots but you have eligible pieces in ${have.size ? `only ${have.size} (${numerals(have)})` : 'none'}`);
    }
    if (short.length) return `${name}: ${short.join('; ')}.`;
    // Each set is possible on its own; check that they fit into different slots together.
    const demands: string[] = [];
    for (const [setId, n] of namedPieces(opt)) for (let k = 0; k < n; k++) demands.push(setId);
    if (!assignable(demands, slotsWith)) return `${name}: you have the pieces, but not in ${demands.length} different slots at once.`;
    if ((opt.flexPairs ?? 0) > 0 || !req.allowBroken) {
      return `${name}: the named sets fit, but the remaining slots cannot be filled with ${(opt.flexPairs ?? 0) > 0 ? 'another 2-piece set' : 'pieces that complete a set effect'} together with them${req.allowBroken ? '' : ' ("No broken sets" is on)'}, or a stat goal rules the builds out.`;
    }
    return `${name}: possible with the named sets alone, so a stat goal rules the builds out.`;
  });
}

/** Can each demanded set piece get its own slot? (Tiny bipartite matching, at most six pieces.) */
function assignable(demands: string[], slotsWith: Map<string, Set<SlotId>>): boolean {
  const owner = new Map<SlotId, number>();
  const tryAssign = (d: number, seen: Set<SlotId>): boolean => {
    for (const slot of slotsWith.get(demands[d]) ?? []) {
      if (seen.has(slot)) continue;
      seen.add(slot);
      const cur = owner.get(slot);
      if (cur === undefined || tryAssign(cur, seen)) {
        owner.set(slot, d);
        return true;
      }
    }
    return false;
  };
  return demands.every((_, d) => tryAssign(d, new Set()));
}
