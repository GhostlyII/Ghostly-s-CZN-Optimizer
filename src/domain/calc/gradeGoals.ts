import type { GameData } from '../gameData';
import { SLOT_IDS, type BuildProfile, type Fragment } from '../types';
import { meetsSetRequirement } from '../optimizer/setRules';
import { profileMainStats, type OptimizerConfig } from '../optimizer/prepare';
import type { BuildRank } from './buildRank';
import type { PreparedCharacter } from './stats';

/**
 * What the build grades mean (the owner, 2026-10-22). Pieces are rated in weighted good rolls for the character
 * (pieceRating.ts): 4 per piece is A, 5 S, 6 the standard (SS), 7 SSS. A and above need the stat goals.
 */
export interface GradeStep {
  rank: 'a' | 's' | 'ss' | 'sss';
  label: string;
  at: number;
  name: string;
  meaning: string;
}

export const GRADE_STEPS: GradeStep[] = [
  { rank: 'a', label: 'A', at: 80, name: 'Built', meaning: 'Recommended sets and main stats, stat goals met; about half the sub-stat rolls useful.' },
  { rank: 's', label: 'S', at: 90, name: 'Well built', meaning: 'About 5 of every 8 sub-stat rolls on each piece in recommended stats.' },
  { rank: 'ss', label: 'SS', at: 100, name: 'Strong', meaning: 'The recommended build: 6 useful rolls per piece at average values.' },
  { rank: 'sss', label: 'SSS', at: 113, name: 'Fully built', meaning: 'The end goal: 7 of 8 rolls useful on every piece, rolled well.' },
];

/**
 * About 1.5% of the build rank per extra good roll: one weighted roll moves a piece's rating ~10% (4 = A 80%,
 * 5 = S 90%, 6 = SS 100%), a sixth of that reaches the piece average, which is 80% of the rank, plus a
 * little damage.
 */
const PERCENT_PER_ROLL = 1.5;

/** The grade's name: "Fully built", "Strong", "Well built", "Built", "Needs work" below A, "Not built yet" without pieces. */
export function gradeName(r: BuildRank): string {
  if (r.pieces === 0) return 'Not built yet';
  if (r.rank === 'zero') return 'Perfect (ZERO)';
  if (r.cappedBy === 'required') return 'Stat goals missed';
  if (r.cappedBy === 'optional') return 'Built (optional goal missed)';
  // A needs the required goals; S and up need every goal.
  const step = [...GRADE_STEPS].reverse().find((s) => r.percent >= s.at && (s.rank === 'a' ? r.unmetRequired.length === 0 : r.targetsMet));
  return step?.name ?? 'Needs work';
}

export interface NextStep {
  step: GradeStep;
  /** Percent still missing (0 when only the stat goals are missing). */
  gap: number;
  /** Rough number of extra useful rolls for the gap. */
  rolls: number;
  /** Stat goals to meet first (A needs the required ones, S and up every goal). */
  goals: string[];
}

/** The next grade to aim for, or null at SSS and above. */
export function nextStep(r: BuildRank): NextStep | null {
  const [a, s] = GRADE_STEPS;
  const step =
    r.unmetRequired.length && r.percent >= a.at ? a : r.unmetOptional.length && r.percent >= s.at ? s : (GRADE_STEPS.find((x) => r.percent < x.at) ?? (r.targetsMet ? null : s));
  if (!step) return null;
  const goals = step.rank === 'a' ? r.unmetRequired : r.unmet;
  const gap = Math.max(0, step.at - r.percent);
  return { step, gap, rolls: Math.ceil(gap / PERCENT_PER_ROLL), goals };
}

export function nextStepText(r: BuildRank): string {
  const n = nextStep(r);
  if (!n) return 'Fully built: the end goal is reached.';
  const goals = n.goals.length ? `Meet the stat goals first (${n.goals.join(', ')}). ` : '';
  const pct = n.gap > 0 ? `${n.step.label} (${n.step.name}) at ${n.step.at}%: ${n.gap.toFixed(1)}% to go, about ${n.rolls} more useful roll${n.rolls === 1 ? '' : 's'}.` : `${n.step.label} (${n.step.name}) once the stat goals are met.`;
  return goals + pct;
}

/** Why a build is held back: empty slots, weak pieces, main stats or sets the guide does not recommend, missed goals. */
export function buildIssues(gd: GameData, p: PreparedCharacter, cfg: OptimizerConfig, profile: BuildProfile | null, worn: Fragment[], r: BuildRank | null): string[] {
  const out: string[] = [];
  const empty = SLOT_IDS.filter((s) => !worn.some((f) => f.slot === s));
  if (empty.length) out.push(`${empty.length} empty slot${empty.length === 1 ? '' : 's'}`);
  const weak = worn.filter((f) => f.rarity !== 'legendary' || f.level < 5).length;
  if (weak) out.push(`${weak} piece${weak === 1 ? '' : 's'} below +5 Legendary`);
  const badMains = (['ideal', 'desire', 'imagination'] as const).filter((slot) => {
    const f = worn.find((x) => x.slot === slot);
    const rec = profileMainStats(profile, slot);
    return f && rec.length > 0 && !rec.includes(f.mainStat.stat);
  });
  if (badMains.length) out.push(`main stat not recommended: ${badMains.map((s) => gd.slotById[s].name).join(', ')}`);
  if (worn.length && cfg.setRequirement.mode === 'options') {
    const counts: Record<string, number> = {};
    for (const f of worn) counts[f.setId] = (counts[f.setId] ?? 0) + 1;
    if (!meetsSetRequirement(cfg.setRequirement, counts, (id) => gd.setById[id]?.pieces, p.stacking)) out.push('sets not one of the recommended options');
  }
  if (r && r.unmetRequired.length) out.push(`stat goals missed: ${r.unmetRequired.join(', ')}`);
  if (r && r.unmetOptional.length) out.push(`optional goals missed (needed for S): ${r.unmetOptional.join(', ')}`);
  // Nothing else wrong but still below A: the sub-stat rolls are the reason.
  if (r && r.pieces > 0 && r.percent < 80 && !out.length) out.push(r.usefulRolls !== null ? `too few useful sub-stat rolls (${r.usefulRolls} of ${r.standardUsefulRolls ?? 36})` : 'sub-stat rolls');
  return out;
}

