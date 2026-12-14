import type { GameData } from '../gameData';
import type { Fragment, StatId } from '../types';
import type { BuildTier } from './buildRank';
import { withPotential7 } from './kit';
import { cappedCritChance, damageParts, kitMode, makeEvaluator, type ConditionalState, type ObjectiveConfig } from './objectives';
import { mainFit, ratePiece, type RatingContext } from './pieceRating';
import { averageRoll } from './buildRank';
import { meanRoll } from './rolls';
import { finalStatsFromVec, type PreparedCharacter } from './stats';
import { I, type StatVec } from './vectors';

/**
 * 5.0.137 "why this score": read-only explanations of numbers the app already shows. Nothing here changes a score, a grade or
 * a search result; the totals are checked against ratePiece and makeEvaluator in the tests.
 */

export interface PieceExplainSub {
  stat: StatId;
  value: number;
  /** How many average rolls the value is worth (value / the average Legendary roll). */
  rolls: number;
  /** What one average roll of this stat is worth to the character (the standard build's three useful sub-stats average 1). */
  weight: number;
  /** weight x rolls. */
  points: number;
}

export interface PieceExplain {
  main: { stat: StatId; /** 0-1: how well the main stat suits this slot for the character. */ fit: number; text: string };
  subs: PieceExplainSub[];
  /** The piece's score: main fit x the sum of the sub-stat points. Equal to ratePiece(...).score. */
  total: number;
  percent: number;
  rank: BuildTier;
  label: string;
}

export function explainPiece(gd: GameData, ctx: RatingContext, f: Pick<Fragment, 'slot' | 'mainStat' | 'rarity' | 'substats'>, forName?: string): PieceExplain {
  const rated = ratePiece(gd, ctx, f);
  const fit = mainFit(gd, ctx.model, f);
  const statLabel = gd.statById[f.mainStat.stat]?.label ?? f.mainStat.stat;
  const who = forName ? ` for ${forName}` : '';
  const text =
    gd.slotById[f.slot]?.fixedMainStat
      ? `Main stat ${statLabel}: fixed for this slot, so it always counts in full${who}`
      : fit >= 0.999
        ? `Main stat ${statLabel}: fits this slot${who}`
        : fit > 0
          ? `Main stat ${statLabel}: counts ${Math.round(fit * 100)}% of the best main stat${who}`
          : `Main stat ${statLabel}: does not suit ${forName ?? 'this character'}`;
  const subs = f.substats.map((s) => {
    const avg = averageRoll(gd, s.stat, 'legendary');
    const rolls = avg > 0 ? s.value / avg : 0;
    const weight = ctx.weights[s.stat] ?? 0;
    return { stat: s.stat, value: s.value, rolls, weight, points: weight * rolls };
  });
  return { main: { stat: f.mainStat.stat, fit, text }, subs, total: rated.score, percent: rated.percent, rank: rated.rank, label: rated.label };
}

export interface RollWorth {
  stat: StatId;
  /** One average Legendary roll of the stat, in the units the stat is shown in. */
  roll: number;
  /** score(gear + one roll) - score(gear). 0 for a stat at a cap (Crit Chance at 100%). */
  delta: number;
  /** delta as a percent of score(gear) (0 when the score is 0). */
  deltaPct: number;
  /** score(gear) itself: 0 means there is nothing to compare a roll against (the table is hidden then). */
  base: number;
  /** Why delta is 0, when it is: at the 100% Crit Chance cap, every hit counts as a crit (Damage goal), or the goal does not weigh the stat. */
  zeroReason?: 'cap' | 'alwaysCrit' | 'notWeighted';
  /** The Crit Chance (%, 0-100) the roll values were measured at: gear, sets, partner and Potential 7, capped at 100 (what the crit cap uses). */
  critChance?: number;
  /** The Crit DMG (%) the score uses at the same point: gear, sets, partner combat bonuses and Potential 7 (see combatCrit). */
  critDmg?: number;
  /** 5.0.139: one plain sentence on why the roll is worth what it is, built from the same inputs as the row. */
  why: string;
}

/** A number with at most `d` decimals, trailing zeros trimmed ("6.5", "11", "1.05"). */
function trim(v: number, d = 2): string {
  return String(Number(v.toFixed(d)));
}

const STAT_WORD: Record<'atk' | 'def' | 'hp', string> = { atk: 'Attack', def: 'Defense', hp: 'HP' };

/**
 * The ONE place that says which Crit Chance (%, capped at 100) and Crit DMG (%) a build is scored with: Potential 7 applied to the
 * finals, then the set and partner combat bonuses, exactly as the evaluator's kit damage reads them (objectives.ts kitDamage). The
 * roll "why" texts and the crit balance both read this, so they never differ.
 */
export function combatCrit(p: PreparedCharacter, finals: ReturnType<typeof finalStatsFromVec>, cond: ConditionalState, partner: ConditionalState): { critChance: number; critDmg: number } {
  const f = withPotential7(p, finals, p.potential7 ?? []).finals;
  return { critChance: cappedCritChance(f.critRate, cond, partner) * 100, critDmg: f.critDmg + cond.critDmg + partner.critDmg };
}

/** Damage shares (0-1) as the Details split lists them: Direct, Extra Attack, DoT and Agony are separate rows. */
interface RollSplit {
  dot: number;
  agony: number;
  extra: number;
}

/** The sentence under a roll row (see RollWorth.why). `split` = the damage split Details shows (null: this goal has none). */
function rollWhy(p: PreparedCharacter, finals: ReturnType<typeof finalStatsFromVec>, cfg: ObjectiveConfig, stat: StatId, roll: number, zero: RollWorth['zeroReason'], crit: { critChance: number; critDmg: number }, split: RollSplit | null): string {
  if (zero === 'cap') return 'Crit Chance is already at the 100% cap, so another roll adds nothing.';
  if (zero === 'alwaysCrit') return 'Every hit counts as a crit for this goal, so Crit Chance adds nothing.';
  const group = stat === 'atkPct' || stat === 'atkFlat' ? 'atk' : stat === 'defPct' || stat === 'defFlat' ? 'def' : stat === 'hpPct' || stat === 'hpFlat' ? 'hp' : null;
  if (zero === 'notWeighted') {
    const named = group ? STAT_WORD[group] : stat === 'critRate' ? 'Crit Chance' : stat === 'critDmg' ? 'Crit DMG' : stat === 'dotDmg' ? 'DoT DMG%' : stat === 'extraDmg' ? 'Extra DMG%' : 'Ego Recovery';
    return `This goal does not count ${named}.`;
  }
  // A guide goal is scored by the guide's stat order, not by a damage formula: no damage mechanism is described.
  if (scoreBasis(cfg) === 'guide') return "The guide's stat order weighs this stat; damage is not computed for this goal.";
  if (group) {
    const outer = group === 'atk' ? p.partner.atkPct + p.extra.atkPct : group === 'def' ? p.partner.defPct + p.extra.defPct : p.partner.hpPct + p.extra.hpPct;
    const tail = outer > 1e-9 ? `, then +${trim(outer, 1)}% from partner and other bonuses` : '';
    const word = STAT_WORD[group];
    if (stat.endsWith('Flat')) return `+${trim(roll)} ${word}${tail}.`;
    // The % roll grows the base (plus the partner's flat value when the game scales it), not the gear's flat Attack.
    const scaled = p.partnerFlatScaled ? p.base[group] + p.partner[group] : p.base[group];
    return `Grows ${p.partnerFlatScaled ? 'base + partner ' : 'base '}${word} (${Math.round(scaled)}) only: +${trim((scaled * roll) / 100, 1)} ${word}${tail}.`;
  }
  if (stat === 'critRate') return `Only crit hits gain; Crit DMG is ${trim(crit.critDmg, 1)}%.`;
  if (stat === 'critDmg') return cfg.kind === 'damage' ? 'Every hit counts as a crit for this goal, so every hit gains.' : `Only crit hits gain (${trim(crit.critChance, 1)}% of hits).`;
  if (stat === 'dotDmg' || stat === 'extraDmg') {
    const dot = stat === 'dotDmg';
    const cur = trim(dot ? finals.dotDmg : finals.extraDmg, 1);
    // Rounded per row exactly as the Details split shows them ("23% + 12%" when Agony is a separate row).
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const kind = dot ? (split && split.agony > 1e-12 ? 'DoT and Agony' : 'DoT') : 'Extra Attack';
    const shares = !split ? '' : dot ? (split.agony > 1e-12 ? `${pct(split.dot)} + ${pct(split.agony)}` : pct(split.dot)) : pct(split.extra);
    return `Adds to the ${cur}% you have; only ${kind} damage${split ? ` (${shares} of this build's damage)` : ''} gains.`;
  }
  return `Adds ${trim(roll)} Ego Recovery to the ${trim(finals.egoRecovery, 1)} you have.`;
}

/** What a score is built from: the character's kit damage, the guide's stat order, or the Shield / Heal / Max HP value. */
export function scoreBasis(cfg: ObjectiveConfig): 'kit' | 'guide' | 'value' {
  if (kitMode(cfg) !== null) return 'kit';
  return cfg.kind === 'shield' || cfg.kind === 'hp' ? 'value' : 'guide';
}

/** The heading of the "change" column in the roll table: what the number is a change OF, for this goal. */
export function rollChangeLabel(cfg: ObjectiveConfig): string {
  const basis = scoreBasis(cfg);
  if (basis === 'kit') return 'Damage change';
  if (basis === 'value') return cfg.kind === 'shield' ? 'Shield / Heal change' : 'Max HP change';
  return 'Score change';
}

/** True when Crit Chance counts toward the goal's score by an average (a kit goal other than Damage, where every hit is a crit). */
export function critChanceCounts(cfg: ObjectiveConfig): boolean {
  return kitMode(cfg) === 'expected';
}

/** What one more average roll of each sub-stat adds to the score of this gear (the objective's own score, not a new formula). */
export function rollWorth(gd: GameData, p: PreparedCharacter, cfg: ObjectiveConfig, gearVec: StatVec, cond: ConditionalState): RollWorth[] {
  const ev = makeEvaluator(gd.formulas, p, cfg);
  const baseFinals = finalStatsFromVec(p, gearVec);
  const base = ev.score(baseFinals, cond);
  // The crit numbers the score uses (gear, sets, partner combat bonuses, Potential 7): one helper for the rows, the why texts and the crit balance.
  const crit = combatCrit(p, baseFinals, cond, ev.partner);
  const capped = crit.critChance >= 100 - 1e-7;
  const critChance = crit.critChance;
  // The damage split the Details card shows (same function, same finals): Direct, Extra Attack, DoT and Agony are separate rows.
  const split: RollSplit | null = kitMode(cfg) === null ? null : (() => {
    const parts = damageParts(gd.formulas, p, cfg, baseFinals, cond);
    const share = (id: string) => parts.find((c) => c.id === id)?.share ?? 0;
    return { dot: share('dot'), agony: share('agony'), extra: share('extra') };
  })();
  const out: RollWorth[] = [];
  for (const stat of gd.substatPool) {
    const roll = meanRoll(stat);
    if (!(roll > 0)) continue;
    const v = Float64Array.from(gearVec);
    v[I[stat]] += roll;
    const delta = ev.score(finalStatsFromVec(p, v), cond) - base;
    const zero = Math.abs(delta) < 1e-9;
    const zeroReason = !zero ? undefined : stat === 'critRate' ? (cfg.kind === 'damage' ? 'alwaysCrit' : capped ? 'cap' : 'notWeighted') : 'notWeighted';
    const why = rollWhy(p, baseFinals, cfg, stat, roll, zeroReason, crit, split);
    out.push({ stat, roll, delta, deltaPct: Math.abs(base) > 1e-12 ? (delta / Math.abs(base)) * 100 : 0, base, zeroReason, critChance, critDmg: crit.critDmg, why });
  }
  return out.sort((a, b) => b.deltaPct - a.deltaPct || b.delta - a.delta);
}

/** What a gain is a gain OF, in a few plain words: "damage" only for a kit damage goal; heal / shield / HP and guide goals use their own wording. */
export function gainWord(cfg: ObjectiveConfig): string {
  const basis = scoreBasis(cfg);
  if (basis === 'kit') return 'damage';
  if (basis === 'value') return cfg.kind === 'shield' ? 'shield / heal' : 'max HP';
  return 'build score';
}

export interface PriorityRow {
  stat: StatId;
  /** 1-based place in the list; stats within 2% of the first stat of their group share its place. */
  place: number;
  /** One average roll's change as a percent of the goal's number (the roll table's own number). */
  deltaPct: number;
}

export interface SubStatPriority {
  /** False when there is nothing to compare a roll against (no score yet): show "No comparison for this build". */
  hasBaseline: boolean;
  /** Stats whose roll adds something, best first. */
  ranked: PriorityRow[];
  /** Stats this goal does not count at all (greyed under "Not counted by this goal"). */
  notCounted: StatId[];
  /** Crit Chance already at the 100% cap (a different reason from "not counted"). */
  capped: StatId[];
  /** Crit Chance on the Damage goal, where every hit already crits. */
  alwaysCrit: StatId[];
  word: string;
}

/** Two gains within this share of each other count as a near-tie. */
const NEAR_TIE = 0.02;

/**
 * "What this build needs next", sub-stat part: the roll-worth rows (same numbers as the table), ranked 1..n. Reporting only: a local
 * comparison of one average roll on this exact build, never a search goal.
 */
export function subStatPriority(rows: RollWorth[], cfg: ObjectiveConfig): SubStatPriority {
  const word = gainWord(cfg);
  if (!rows.length || rows.every((r) => Math.abs(r.base) < 1e-12)) return { hasBaseline: false, ranked: [], notCounted: [], capped: [], alwaysCrit: [], word };
  const shown = rows.filter((r) => r.delta > 1e-9).sort((a, b) => b.deltaPct - a.deltaPct || b.delta - a.delta);
  const ranked: PriorityRow[] = [];
  let leader = 0;
  shown.forEach((r, i) => {
    if (i > 0 && Math.abs(shown[leader].deltaPct - r.deltaPct) > NEAR_TIE * Math.abs(shown[leader].deltaPct)) leader = i;
    ranked.push({ stat: r.stat, place: leader + 1, deltaPct: r.deltaPct });
  });
  const zero = rows.filter((r) => !(r.delta > 1e-9));
  const of = (reason: NonNullable<RollWorth['zeroReason']>) => zero.filter((r) => (r.zeroReason ?? 'notWeighted') === reason).map((r) => r.stat);
  return { hasBaseline: true, ranked, notCounted: of('notWeighted'), capped: of('cap'), alwaysCrit: of('alwaysCrit'), word };
}

export interface MainStatAdvice {
  slot: 'ideal' | 'desire' | 'imagination';
  /** First tier: equal preference when it lists several stats. */
  best: StatId[];
  /** Next tier, when the guide lists one. */
  alt: StatId[];
  /** The alternative is only slightly behind the best tier (relation '>=' to it). */
  altClose: boolean;
}

/** The guide's main stats for slots IV-VI from the profile's tiers; a slot the guide does not cover is left out. Not compared with the sub-stat ranking. */
export function mainStatAdvice(profile: { mainStats: Partial<Record<'ideal' | 'desire' | 'imagination', { tiers: { stats: StatId[]; rel?: string | null }[] } | null>> } | null | undefined): MainStatAdvice[] {
  const out: MainStatAdvice[] = [];
  for (const slot of ['ideal', 'desire', 'imagination'] as const) {
    const tiers = profile?.mainStats?.[slot]?.tiers;
    if (!tiers?.length || !tiers[0].stats.length) continue;
    out.push({ slot, best: tiers[0].stats, alt: tiers[1]?.stats ?? [], altClose: tiers[1]?.rel === '>=' });
  }
  return out;
}


export interface BestNextRoll {
  /** The first-place stats (a near-tie lists each), best first, with the roll table's own change percent. */
  stats: { stat: StatId; deltaPct: number }[];
  /** What the gain is a gain of: "damage", "shield / heal", "max HP" or "build score". */
  word: string;
}

/** "Best next roll": the first-place group of the sub-stat priority (same places as "What this build needs next"), or null with nothing to compare. */
export function bestNextRoll(rows: RollWorth[], cfg: ObjectiveConfig): BestNextRoll | null {
  const pr = subStatPriority(rows, cfg);
  if (!pr.hasBaseline || !pr.ranked.length) return null;
  return { stats: pr.ranked.filter((r) => r.place === 1).map((r) => ({ stat: r.stat, deltaPct: r.deltaPct })), word: gainWord(cfg) };
}
