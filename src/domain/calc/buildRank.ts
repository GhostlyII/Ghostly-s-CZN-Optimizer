import type { GameData } from '../gameData';
import { SLOT_IDS, type BuildProfile, type Fragment, type RarityId, type SlotId, type StatId } from '../types';
import { checkConstraints, conditionalFromSets, kitMode, makeEvaluator, priorityWeights, type ObjectiveConfig, type StatConstraint } from './objectives';
import { analyzeRolls, meanRollOf, type PieceRank } from './rolls';
import { computeBuildStats, type PreparedCharacter } from './stats';
import { ratePiece, ratingContext, type PieceRating } from './pieceRating';

/**
 * Build rank, in the spirit of the Fribbels optimizers' character score (the owner, 2026-10-22: sub-stats decide):
 *
 *   percent = 80% x the average of the six pieces' ratings for this character (pieceRating.ts; an empty
 *             slot rates 0) + 20% x how hard the build hits (or how well it fills its role) against a
 *             STANDARD build, where the set effects count.
 *
 * Both parts read 100 on the standard build, so it stays SS.
 *
 * The standard build is a solid, realistic set of six +5 Legendary pieces:
 *  - sets: the strongest of the recommended set options (the profile's, or the next source's when it lists
 *    none); other slots get sets that give no bonus;
 *  - main stats: slots I-III fixed; IV-VI the recommended main stat worth the most to this character;
 *  - sub-stats: on each piece, the three of the guides' recommended sub-stats worth the most per roll to
 *    this character (2026-10-22; before, any stats) plus one it does not use (a real piece almost never
 *    has four useful sub-stats), at average roll values, two rolls each (8 rolls as at +5; four upgrades
 *    land on four sub-stats one each, on average).
 *
 * Damage part = (build's gain over no gear) / (standard build's gain over no gear) x 100, with the same
 * partner and character settings, so only the gear is compared. For kit damage (Weighted stats on the
 * kit basis, and Damage) it is the build's damage / the standard build's damage x 100 (5.0.10).
 *
 * Grades use Fribbels' published benchmark thresholds: S 90%, S+ 95%, SS 100%, SS+ 106%,
 * SSS 113%, SSS+ 121%, WTF 130%, WTF+ 140%. This is a CZN benchmark, not HSR rotation simulation.
 * Enabled stat targets (the guides' stat goals) are mandatory: a missed required goal caps the grade at B+
 * (A needs it), a missed optional goal at A+ (S and up need every goal) (the owner, 2026-10-22).
 *
 * Useful rolls (the owner, 2026-10-22: "scoring should be based on how many substat rolls the character has on
 * top of what's recommended"): the number of sub-stat rolls that landed in a stat the guide recommends
 * (its substat priority, up to a ">>>" gap), next to the standard build's 36 (six pieces x three useful
 * sub-stats x two rolls). It shows how well the pieces were chosen and rolled for this character,
 * independent of the damage formula.
 */

/** Fribbels HSR benchmark grade thresholds; CZN retains its own benchmark and scoring model.
 * AEON requires Fribbels-verified relic imports and has no CZN equivalent. */
export type BuildTier = PieceRank | 'wtf' | 'zero';
export const BUILD_RANK_CUTOFFS: [BuildTier, number, '+' | ''][] = [
  ['zero', 150, ''],
  ['wtf', 140, '+'], ['wtf', 130, ''],
  ['sss', 121, '+'], ['sss', 113, ''],
  ['ss', 106, '+'], ['ss', 100, ''],
  ['s', 95, '+'], ['s', 90, ''],
  ['a', 85, '+'], ['a', 80, ''],
  ['b', 75, '+'], ['b', 70, ''],
  ['c', 65, '+'], ['c', 60, ''],
  ['d', 55, '+'], ['d', 50, ''],
  ['f', 45, '+'], ['f', 40, ''],
];

export interface BuildRank {
  rank: BuildTier;
  /** Explicit Fribbels grade suffix; minus grades are not used. */
  modifier: '+' | '-' | '';
  /** Rank and modifier as text, e.g. "S+". */
  label: string;
  /**
   * Build vs the standard build, in percent: 80% piece ratings + 20% damage / role, then anchored (2026-11-21, Fribbels-style):
   * up to 100 as measured; above 100 stretched so the PERFECT build (see perfectBuild) reads 200.
   */
  percent: number;
  /** The same percent before the anchoring above. */
  rawPercent: number;
  /** What the perfect build scores on the raw scale (null when the anchor was not usable: the percent is then raw). */
  perfectPercent: number | null;
  /**
   * The Growth Guide's goal: sub-stat rolls in the game's valid sub-stats across the worn pieces against the bar the game sets for
   * this character (18, 24 or 30). Null when the game data has no goal for the character.
   */
  gameBar: { valid: number; bar: number; met: boolean } | null;
  /**
   * How lucky the rolls in the game's valid sub-stats were (null without a guide or valid rolls): rolls rated high (top third of the
   * roll range), mid or low, and the average quality 0-100 (100 = every valid roll maximal). A line with several rolls is rated by
   * its average roll.
   */
  rollLuck: { high: number; mid: number; low: number; quality: number } | null;
  /** ZERO needs 150% plus: every goal met, six +5 pieces, verified data (read in game or synced). */
  zero: { reachable: boolean; missing: string[] };
  /** Damage (or role score) vs the standard build, in percent; what the Optimizer maximizes. */
  damagePercent: number;
  /** Average of the six pieces' rating percents (empty slots 0). */
  piecesPercent: number;
  /** Each worn piece's rating for this character, by fragment id. */
  pieceRatings: Record<string, PieceRating>;
  /** Percent needed for the next rank up (null at WTF+ or when a missed target caps the rank). */
  nextAt: number | null;
  pieces: number;
  targetsMet: boolean;
  /** Enabled targets the build misses, e.g. "DEF ≥ 350 (has 331)". */
  unmet: string[];
  /** Missed required goals (A needs them) and missed optional ones (S needs them). */
  unmetRequired: string[];
  unmetOptional: string[];
  /** True when the rank was lowered because a target is missed: to B+ (required) or A+ (optional). */
  cappedByTargets: boolean;
  cappedBy: 'required' | 'optional' | null;
  /** Sub-stat rolls in stats the guide recommends (null without a guide priority). */
  usefulRolls: number | null;
  /** The same count for the standard build (36 when three sub-stats are recommended). */
  standardUsefulRolls: number | null;
  /** All sub-stat rolls on the worn pieces. */
  totalRolls: number;
}

function prioritySubstats(profile: BuildProfile): StatId[] {
  const out: StatId[] = [];
  for (const [i, t] of (profile.substats?.tiers ?? []).entries()) {
    if (i > 0 && t.rel === '>>>') break;
    out.push(...(t.stats as StatId[]));
  }
  return out;
}

/**
 * Sub-stats recommended for this build: its substat list up to a ">>>" gap ("much lower"). For the game build that is exactly the game's
 * valid sub-stats (main-only stats are not in it), plus any stat the app's math proved worth it for this character (see mathOrderSubstats).
 * A custom build only uses its own list. Null when nothing is listed.
 */
export function recommendedSubstats(gd: GameData, profile: BuildProfile | null): Set<StatId> | null {
  void gd;
  if (!profile) return null;
  const out = new Set<StatId>(prioritySubstats(profile));
  return out.size ? out : null;
}

/** Roll count of every sub-stat line (imported counts, else inferred from the level; the smallest fitting count when unsure). */
function rollCounts(gd: GameData, f: Fragment): number[] {
  const a = analyzeRolls(gd, f);
  return f.substats.map((s, i) => s.rolls ?? a.perSubstat[i].inferred ?? a.perSubstat[i].possible[0] ?? 1);
}

/** Useful rolls and all rolls on a set of pieces. */
export function countRolls(gd: GameData, frags: Fragment[], useful: Set<StatId> | null): { useful: number | null; total: number } {
  let u = 0;
  let total = 0;
  for (const f of frags) {
    const ks = rollCounts(gd, f);
    f.substats.forEach((s, i) => {
      total += ks[i];
      if (useful?.has(s.stat)) u += ks[i];
    });
  }
  return { useful: useful ? u : null, total };
}

/** High / mid / low rolls and the average roll quality among the rolls that landed in `useful` stats. */
export function rollLuck(gd: GameData, frags: Fragment[], useful: Set<StatId>): BuildRank['rollLuck'] {
  let high = 0, mid = 0, low = 0, sum = 0;
  for (const f of frags) {
    const a = analyzeRolls(gd, f);
    f.substats.forEach((s, i) => {
      if (!useful.has(s.stat)) return;
      const roll = gd.substatRolls[s.stat]?.[f.rarity];
      const k = s.rolls ?? a.perSubstat[i].inferred ?? a.perSubstat[i].possible[0] ?? 1;
      if (!roll || !(roll.max > roll.min)) return;
      const q = Math.max(0, Math.min(1, (s.value - k * roll.min) / (k * (roll.max - roll.min))));
      sum += q * k;
      if (q >= 2 / 3) high += k;
      else if (q >= 1 / 3) mid += k;
      else low += k;
    });
  }
  const n = high + mid + low;
  return n ? { high, mid, low, quality: Math.round((1000 * sum) / n) / 10 } : null;
}

const T = '1970-01-01T00:00:00.000Z';
/** Share of the piece ratings in the build rank (the rest is damage / role). */
export const PIECES_SHARE = 0.8;
const STANDARD_ROLLS = 2;
const USEFUL_SUBS = 3;

function piece(slot: SlotId, setId: string, main: { stat: StatId; value: number }, subs: { stat: StatId; value: number; rolls?: number }[]): Fragment {
  return {
    id: `standard-${slot}`,
    slot,
    setId,
    rarity: 'legendary',
    level: 5,
    mainStat: main,
    substats: subs,
    locked: false,
    favorite: false,
    equippedBy: null,
    reservedFor: null,
    tags: [],
    notes: '',
    source: { kind: 'manual', at: T },
    createdAt: T,
    updatedAt: T,
  };
}

export function averageRoll(gd: GameData, stat: StatId, rarity: RarityId = 'legendary'): number {
  const r = gd.substatRolls[stat]?.[rarity];
  if (!r) return 0;
  return meanRollOf(r); // 5.0.137: exact mean, no longer rounded to the step
}

export function maxMain(gd: GameData, stat: StatId, rarity: RarityId = 'legendary'): number {
  return gd.mainStatRanges[stat]?.[rarity]?.[1] ?? 0;
}

/** Sets for the six slots: the first recommended option, then sets with no bonus for the rest. */
/**
 * The set options the standard build may use: the profile's own, or, when it lists none, the character's next built-in build's.
 */
function recommendedSetOptions(gd: GameData, profile: BuildProfile | null): BuildProfile['setOptions'] {
  const own = profile?.setOptions.filter((o) => o.sets.length > 0) ?? [];
  if (own.length || !profile) return own;
  for (const other of gd.profilesByCharacter[profile.characterId] ?? []) {
    const opts = other.setOptions.filter((o) => o.sets.length > 0);
    if (opts.length) return opts;
  }
  return [];
}

function standardSets(gd: GameData, option: BuildProfile['setOptions'][number] | undefined): Record<SlotId, string> {
  const out = {} as Record<SlotId, string>;
  const slots = [...SLOT_IDS];
  const used = new Set<string>();
  for (const s of option?.sets ?? []) {
    used.add(s.setId);
    for (let i = 0; i < s.pieces && slots.length; i++) out[slots.shift()!] = s.setId;
  }
  // Remaining slots: one piece each of sets not in the option, so they add no set effect.
  const fillers = gd.sets.filter((s) => !used.has(s.id));
  for (const slot of slots) out[slot] = (fillers.shift() ?? gd.sets[0]).id;
  return out;
}

/**
 * What each stat is worth to one character: the score gained (in their Stats Priority) per point of
 * each stat, measured on top of their standard build, plus the standard build itself. Shared by the
 * build rank and the piece potential so the two always agree.
 */
export interface StatValueModel {
  /** Score per 1 point of a stat (1 for flat stats, 1% for percent stats); 0 for stats the character does not use. */
  perUnit: Partial<Record<StatId, number>>;
  /** Main stat of the standard build per slot (the most valuable recommended one for IV-VI). */
  mains: Record<SlotId, StatId>;
  /** Sub-stats from most to least valuable per average roll. */
  ranked: StatId[];
  standard: Fragment[];
}

export function statValueModel(gd: GameData, p: PreparedCharacter, objective: ObjectiveConfig, profile: BuildProfile | null): StatValueModel {
  const ev = makeEvaluator(gd.formulas, p, objective);
  const scoreOf = (frags: Fragment[]) => {
    const st = computeBuildStats(gd, p, frags);
    return ev.score(st.finals, conditionalFromSets(st.sets.active, objective));
  };
  // The strongest of the recommended set options for this character (100% = the best recommended setup).
  const options = recommendedSetOptions(gd, profile);
  const firstMains = (sets: Record<SlotId, string>) =>
    SLOT_IDS.map((slot) => {
      const def = gd.slotById[slot];
      const rec = profile?.mainStats[slot as 'ideal' | 'desire' | 'imagination']?.tiers[0]?.stats.find((x) => def.mainStats.includes(x));
      const stat = def.fixedMainStat ? def.mainStats[0] : (rec ?? def.mainStats[0]);
      return piece(slot, sets[slot], { stat, value: maxMain(gd, stat) }, []);
    });
  let sets = standardSets(gd, options[0]);
  let bestSetScore = -Infinity;
  for (const o of options.length ? options : [undefined]) {
    const candidate = standardSets(gd, o);
    const sc = scoreOf(firstMains(candidate));
    if (sc > bestSetScore) {
      bestSetScore = sc;
      sets = candidate;
    }
  }

  // Main stats: fixed for I-III; for IV-VI, among the recommended ones (or all allowed ones), the most valuable.
  const mains = {} as Record<SlotId, StatId>;
  for (const slot of SLOT_IDS) {
    const def = gd.slotById[slot];
    if (def.fixedMainStat) {
      mains[slot] = def.mainStats[0];
      continue;
    }
    const recommended = profile?.mainStats[slot as 'ideal' | 'desire' | 'imagination']?.tiers[0]?.stats.filter((s) => def.mainStats.includes(s)) ?? [];
    const options = recommended.length ? recommended : def.mainStats;
    let best = options[0];
    let bestScore = -Infinity;
    for (const stat of options) {
      const s = scoreOf([piece(slot, sets[slot], { stat, value: maxMain(gd, stat) }, [])]);
      if (s > bestScore) {
        bestScore = s;
        best = stat;
      }
    }
    mains[slot] = best;
  }
  const mainPieces = SLOT_IDS.map((slot) => piece(slot, sets[slot], { stat: mains[slot], value: maxMain(gd, mains[slot]) }, []));
  const mainScore = scoreOf(mainPieces);

  // Which sub-stats matter: one average roll of each on top of the main stats.
  const rollValue = new Map<StatId, number>();
  for (const stat of gd.substatPool) {
    const withRoll = mainPieces.map((f, i) => (i === 0 ? { ...f, substats: [{ stat, value: averageRoll(gd, stat) }] } : f));
    rollValue.set(stat, scoreOf(withRoll) - mainScore);
  }
  const ranked = [...gd.substatPool].sort((a, b) => (rollValue.get(b) ?? 0) - (rollValue.get(a) ?? 0));

  // Standard pieces: the three best of the guides' recommended sub-stats (any stats when they list fewer),
  // plus the least useful one, two average rolls each.
  const recommended = recommendedSubstats(gd, profile);
  const standard = mainPieces.map((f) => {
    const eligible = ranked.filter((s) => s !== f.mainStat.stat);
    const best = [...eligible.filter((s) => recommended?.has(s)), ...eligible.filter((s) => !recommended?.has(s))].slice(0, USEFUL_SUBS);
    const junk = eligible.filter((s) => !best.includes(s));
    const subs = [...best, junk[junk.length - 1]];
    return { ...f, substats: subs.map((stat) => ({ stat, value: Math.round(averageRoll(gd, stat) * STANDARD_ROLLS * 10) / 10, rolls: STANDARD_ROLLS })) };
  });

  // Value per point of every stat, measured on top of the standard build (adds one average roll, or 1 point for main-only stats).
  const stdScore = scoreOf(standard);
  const perUnit: Partial<Record<StatId, number>> = {};
  for (const s of gd.stats) {
    const amount = gd.substatPool.includes(s.id) ? averageRoll(gd, s.id) : 1;
    if (!(amount > 0)) continue;
    const extra = standard.map((f, i) => (i === 0 ? { ...f, substats: [...f.substats, { stat: s.id, value: amount }] } : f));
    perUnit[s.id] = Math.max(0, (scoreOf(extra) - stdScore) / amount);
  }
  return { perUnit, mains, ranked, standard };
}

/** The standard build for this character (see the file comment). */
export function standardBuild(gd: GameData, p: PreparedCharacter, objective: ObjectiveConfig, profile: BuildProfile | null): Fragment[] {
  return statValueModel(gd, p, objective, profile).standard;
}

const STAT_SHORT: Record<string, string> = { atk: 'ATK', def: 'DEF', hp: 'HP', critRate: 'Crit Chance', critDmg: 'Crit DMG', egoRecovery: 'Ego Rec.', extraDmg: 'Extra DMG', dotDmg: 'DoT DMG' };

/**
 * The PERFECT build (2026-11-21): the standard build's sets and main stats, and on every piece the character's four most
 * valuable sub-stats (the guides' recommended ones first) at maximum roll values: five rolls on the best stat and one on
 * each of the other three (8 rolls in all, the most any stat can hold is 6). It anchors the top of the percent scale at
 * 200, as Fribbels' "perfection" build does; the standard build stays at 100.
 */
export function perfectBuild(gd: GameData, model: StatValueModel, profile: BuildProfile | null): Fragment[] {
  const recommended = recommendedSubstats(gd, profile);
  return model.standard.map((f) => {
    const eligible = model.ranked.filter((s) => s !== f.mainStat.stat);
    const lines = [...eligible.filter((s) => recommended?.has(s)), ...eligible.filter((s) => !recommended?.has(s))].slice(0, 4);
    return {
      ...f,
      substats: lines.map((stat, i) => {
        const r = gd.substatRolls[stat]?.legendary;
        const rolls = i === 0 ? 5 : 1;
        const step = r?.step || 0.1;
        return { stat, value: Math.round(((r?.max ?? 0) * rolls) / step) * step, rolls };
      }),
    };
  });
}

/** Anchoring above 100: the perfect build reads 200. Unusable (null) when the perfect build is barely better than the standard one. */
export function anchorPercent(raw: number, perfectRaw: number | null): number {
  if (raw <= 100 || perfectRaw === null || perfectRaw - 100 < 10) return raw;
  return 100 + ((raw - 100) * 100) / (perfectRaw - 100);
}

/** Exact public Fribbels benchmark thresholds, through WTF+ (no verified-import tier). */
export function gradePercent(percent: number, allowZero = false): { rank: BuildTier; modifier: '+' | ''; nextAt: number | null } {
  const cutoffs = allowZero ? BUILD_RANK_CUTOFFS : BUILD_RANK_CUTOFFS.filter(([rank]) => rank !== 'zero');
  const idx = cutoffs.findIndex(([, min]) => percent >= min);
  const i = idx < 0 ? cutoffs.length - 1 : idx;
  const [rank, , modifier] = cutoffs[i];
  return { rank, modifier, nextAt: i > 0 ? cutoffs[i - 1][1] : null };
}

export function buildRank(
  gd: GameData,
  p: PreparedCharacter,
  objective: ObjectiveConfig,
  profile: BuildProfile | null,
  constraints: StatConstraint[],
  worn: Fragment[],
  /** The character's StatValueModel (preferred), or only its standard build (the model is then computed here). */
  modelOrStandard?: StatValueModel | Fragment[],
): BuildRank {
  const model = modelOrStandard && !Array.isArray(modelOrStandard) ? modelOrStandard : statValueModel(gd, p, objective, profile);
  const standard = Array.isArray(modelOrStandard) ? modelOrStandard : model.standard;
  const ev = makeEvaluator(gd.formulas, p, objective);
  const scoreOf = (frags: Fragment[]) => {
    const st = computeBuildStats(gd, p, frags);
    return { score: ev.score(st.finals, conditionalFromSets(st.sets.active, objective)), finals: st.finals, screenFinals: st.screenFinals };
  };
  const none = scoreOf([]).score;
  const actual = scoreOf(worn);
  const std = scoreOf(standard).score;
  const damageOf = (score: number) => (kitMode(objective) ? (std > 1e-9 ? (score / std) * 100 : 0) : std - none > 1e-9 ? ((score - none) / (std - none)) * 100 : 0);
  // Kit damage: the build's damage as a share of the standard build's (a character deals damage without
  // gear too, so the share of the gain would exaggerate small differences). Other goals: share of the
  // gain over no gear.
  const damagePercent = damageOf(actual.score);
  const ctx = ratingContext(gd, model, profile);
  const pieceRatings: Record<string, PieceRating> = {};
  for (const f of worn) pieceRatings[f.id] = ratePiece(gd, ctx, f);
  const piecesPercent = SLOT_IDS.reduce((sum, slot) => {
    const f = worn.find((x) => x.slot === slot);
    return sum + (f ? pieceRatings[f.id].percent : 0);
  }, 0) / SLOT_IDS.length;
  const rawPercent = worn.length ? PIECES_SHARE * piecesPercent + (1 - PIECES_SHARE) * damagePercent : 0;
  // The perfect build on the same scale (only needed above 100, so skipped for builds below it).
  let perfectPercent: number | null = null;
  if (rawPercent > 100) {
    const perfect = perfectBuild(gd, model, profile);
    const perfectPieces = perfect.reduce((sum, f) => sum + ratePiece(gd, ctx, f).percent, 0) / SLOT_IDS.length;
    perfectPercent = PIECES_SHARE * perfectPieces + (1 - PIECES_SHARE) * damageOf(scoreOf(perfect).score);
  }
  const percent = anchorPercent(rawPercent, perfectPercent);
  const check = checkConstraints(actual.finals, constraints, actual.screenFinals);
  const text = (d: (typeof check.details)[number]) => `${STAT_SHORT[d.stat] ?? d.stat} ${d.min !== undefined ? `≥ ${d.min}` : `≤ ${d.max}`} (has ${Math.round(d.value * 10) / 10})`;
  const optionalAt = (i: number) => !!constraints[i]?.optional;
  const unmetRequired = check.details.filter((d, i) => !d.ok && !optionalAt(i)).map(text);
  const unmetOptional = check.details.filter((d, i) => !d.ok && optionalAt(i)).map(text);
  const unmet = [...unmetRequired, ...unmetOptional.map((u) => `${u}, optional`)];
  let { rank, modifier, nextAt } = gradePercent(percent, true);
  // A missed required goal holds the grade at B+ (A needs it); a missed optional one at A+ (S needs it).
  const cappedBy: 'required' | 'optional' | null = unmetRequired.length && percent >= 80 ? 'required' : unmetOptional.length && percent >= 90 ? 'optional' : null;
  const cappedByTargets = cappedBy !== null;
  if (cappedBy) {
    rank = cappedBy === 'required' ? 'b' : 'a';
    modifier = '+';
    nextAt = null;
  }
  // ZERO (the tier above WTF+): 150% or more, and only with every goal met, six +5 pieces and verified data
  // (read in game or synced: source kind ocr or import; hand-typed and sample pieces cap at WTF+).
  const zeroMissing: string[] = [];
  if (unmet.length) zeroMissing.push('every stat goal met');
  if (worn.length < 6 || worn.some((f) => f.level < 5 || f.rarity !== 'legendary')) zeroMissing.push('six +5 Legendary pieces');
  if (worn.some((f) => f.source.kind !== 'ocr' && f.source.kind !== 'import')) zeroMissing.push('pieces read in game or synced (not typed in)');
  const zero = { reachable: zeroMissing.length === 0, missing: zeroMissing };
  if (rank === 'zero' && !zero.reachable) {
    rank = 'wtf';
    modifier = '+';
    nextAt = 150;
  }
  const guide = gd.gameTables?.growthGuide[p.characterId];
  const guideSet = guide ? new Set<StatId>(guide.validSubstats) : null;
  const gameBar = guide && guideSet ? (() => { const c = countRolls(gd, worn, guideSet).useful ?? 0; return { valid: c, bar: guide.validSubCount, met: c >= guide.validSubCount }; })() : null;
  const luck = rollLuck(gd, worn, guideSet ?? recommendedSubstats(gd, profile) ?? new Set<StatId>());
  const useful = recommendedSubstats(gd, profile);
  const mine = countRolls(gd, worn, useful);
  const stdRolls = countRolls(gd, standard, useful);
  return {
    rank, modifier, label: `${rank.toUpperCase()}${modifier}`, percent, rawPercent, perfectPercent, zero, gameBar, rollLuck: luck, damagePercent, piecesPercent, pieceRatings, nextAt, pieces: worn.length, targetsMet: unmet.length === 0, unmet, unmetRequired, unmetOptional, cappedByTargets, cappedBy,
    usefulRolls: mine.useful, standardUsefulRolls: stdRolls.useful, totalRolls: mine.total,
  };
}
