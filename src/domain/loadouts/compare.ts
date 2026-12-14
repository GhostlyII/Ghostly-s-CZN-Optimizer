import { checkConstraints, conditionalFromSets, makeEvaluator, type ObjectiveConfig, type StatConstraint } from '../calc/objectives';
import { computeBuildStats, type BuildStats, type PreparedCharacter } from '../calc/stats';
import type { GameData } from '../gameData';
import { FINAL_STAT_IDS, SLOT_IDS, type FinalStatId, type Fragment, type SlotId } from '../types';

export interface StatDiff {
  stat: FinalStatId;
  current: number;
  proposed: number;
  diff: number;
  /** Relative change in %, only when the current value is a meaningful positive base. */
  pct: number | null;
  targetCurrent?: boolean;
  targetProposed?: boolean;
}

export interface SlotChange {
  slot: SlotId;
  current: Fragment | null;
  proposed: Fragment | null;
  changed: boolean;
  /** Character that currently wears the proposed piece (if it is not the target character). */
  takenFrom: string | null;
}

export interface BuildComparison {
  current: BuildStats;
  proposed: BuildStats;
  stats: StatDiff[];
  slots: SlotChange[];
  sets: { gained: string[]; lost: string[]; kept: string[] };
  score: { current: number; proposed: number; unit: string; exact: boolean };
  affectedCharacters: { characterId: string; slots: SlotId[] }[];
}

export function compareBuilds(
  gd: GameData,
  p: PreparedCharacter,
  objective: ObjectiveConfig,
  characterId: string,
  current: Partial<Record<SlotId, Fragment>>,
  proposed: Partial<Record<SlotId, Fragment | null>>,
  constraints: StatConstraint[] = [],
): BuildComparison {
  const curFrags = SLOT_IDS.map((s) => current[s]).filter((f): f is Fragment => !!f);
  const propFrags = SLOT_IDS.map((s) => proposed[s]).filter((f): f is Fragment => !!f);
  const cur = computeBuildStats(gd, p, curFrags);
  const prop = computeBuildStats(gd, p, propFrags);
  const ev = makeEvaluator(gd.formulas, p, objective);
  const curCons = checkConstraints(cur.finals, constraints, cur.screenFinals);
  const propCons = checkConstraints(prop.finals, constraints, prop.screenFinals);
  const stats: StatDiff[] = FINAL_STAT_IDS.map((stat) => {
    const a = cur.finals[stat];
    const b = prop.finals[stat];
    const indices = constraints.flatMap((c, i) => c.stat === stat ? [i] : []);
    return {
      stat,
      current: a,
      proposed: b,
      diff: b - a,
      // A relative change is meaningful for flat stats; % stats already show their change in points.
      pct: a > 1e-9 && (stat === 'atk' || stat === 'def' || stat === 'hp' || stat === 'egoRecovery') ? ((b - a) / a) * 100 : null,
      targetCurrent: indices.length ? indices.every(i => curCons.details[i].ok) : undefined,
      targetProposed: indices.length ? indices.every(i => propCons.details[i].ok) : undefined,
    };
  });
  const slots: SlotChange[] = SLOT_IDS.map((slot) => {
    const c = current[slot] ?? null;
    const n = proposed[slot] ?? null;
    return { slot, current: c, proposed: n, changed: (c?.id ?? null) !== (n?.id ?? null), takenFrom: n && n.equippedBy && n.equippedBy !== characterId ? n.equippedBy : null };
  });
  const curSets = new Set(cur.sets.active.map((a) => a.setId));
  const propSets = new Set(prop.sets.active.map((a) => a.setId));
  const affected = new Map<string, SlotId[]>();
  for (const s of slots) if (s.takenFrom) affected.set(s.takenFrom, [...(affected.get(s.takenFrom) ?? []), s.slot]);
  return {
    current: cur,
    proposed: prop,
    stats,
    slots,
    sets: {
      gained: [...propSets].filter((s) => !curSets.has(s)),
      lost: [...curSets].filter((s) => !propSets.has(s)),
      kept: [...propSets].filter((s) => curSets.has(s)),
    },
    score: {
      current: ev.score(cur.finals, conditionalFromSets(cur.sets.active, objective)),
      proposed: ev.score(prop.finals, conditionalFromSets(prop.sets.active, objective)),
      unit: ev.unitLabel,
      exact: ev.exact,
    },
    affectedCharacters: [...affected.entries()].map(([characterId, s]) => ({ characterId, slots: s })),
  };
}

export interface SwapStep {
  kind: 'unequip' | 'take' | 'equip';
  slot: SlotId;
  fragmentId: string;
  fromCharacter: string | null;
  text: string;
}

/** Minimal ordered steps to go from the current equipment to the proposed one (unchanged slots are skipped). */
export function swapPlan(gd: GameData, characterId: string, comparison: BuildComparison): SwapStep[] {
  const name = (id: string | null) => (id ? gd.characterById[id]?.name ?? id : '');
  const me = name(characterId);
  const steps: SwapStep[] = [];
  for (const s of comparison.slots) {
    if (!s.changed) continue;
    const slotName = `${gd.slotById[s.slot].name} (${gd.slotById[s.slot].numeral})`;
    if (s.current && !s.proposed) steps.push({ kind: 'unequip', slot: s.slot, fragmentId: s.current.id, fromCharacter: characterId, text: `Unequip the ${slotName} fragment from ${me}.` });
    if (s.proposed) {
      if (s.takenFrom) steps.push({ kind: 'take', slot: s.slot, fragmentId: s.proposed.id, fromCharacter: s.takenFrom, text: `Take the ${slotName} fragment from ${name(s.takenFrom)} (they will have that slot empty).` });
      steps.push({ kind: 'equip', slot: s.slot, fragmentId: s.proposed.id, fromCharacter: null, text: `Equip the new ${slotName} fragment on ${me}${s.current ? ' (replaces the current one)' : ''}.` });
    }
  }
  return steps;
}
