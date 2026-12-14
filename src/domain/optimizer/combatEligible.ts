import { uptimeKey } from '../calc/sets';
import type { GameData } from '../gameData';
import { effectiveSetRequirement, optionSlots } from './setRules';
import type { CandidateItem, SetRequirement } from './types';

/**
 * Round 1.0 C3 (#424): the set effects the Combat-only list shows, i.e. the ones this run can actually score.
 * An effect (not a plain stat) is listed when it has a share (now or by default), the pool has enough slots of its set,
 * and the set rules allow the set. Sets in `alwaysList` (worn or required sets that are not counted) are always listed.
 */
export function scorableSetEffects(args: {
  sets: GameData['sets'];
  requirement: SetRequirement;
  candidates: Pick<CandidateItem, 'slot' | 'setId'>[];
  uptimes: Record<string, number>;
  defaultUptimes: Record<string, number>;
  alwaysList?: Set<string>;
}): Set<string> {
  const req = effectiveSetRequirement({ sets: args.sets }, args.requirement);
  const slotsBySet = new Map<string, Set<string>>();
  for (const c of args.candidates) {
    const s = slotsBySet.get(c.setId) ?? new Set<string>();
    s.add(c.slot);
    slotsBySet.set(c.setId, s);
  }
  const allowed = (setId: string, pieces: number): boolean => {
    if (req.mode !== 'options' || req.options.length === 0) return true;
    return req.options.some((o) => o.sets.some((s) => s.setId === setId) || (pieces === 2 && (o.flexPairs ?? 0) > 0) || pieces <= 6 - optionSlots(o));
  };
  const out = new Set<string>();
  for (const s of args.sets) {
    const always = args.alwaysList?.has(s.id) ?? false;
    const usable = always || ((slotsBySet.get(s.id)?.size ?? 0) >= s.pieces && allowed(s.id, s.pieces));
    if (!usable) continue;
    s.effects.forEach((e, i) => {
      if (e.kind === 'stat') return;
      const key = uptimeKey(s.id, i);
      const dflt = args.defaultUptimes[key] ?? e.defaultUptime;
      // What the search counts now: a saved share wins, else the effect's own default (as uptimeFor in calc/objectives.ts).
      const live = args.uptimes[key] ?? e.defaultUptime;
      if (always || live > 0 || dflt > 0) out.add(key);
    });
  }
  return out;
}
