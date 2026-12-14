import { expectedSubstatCount, mainStatValueAt } from '../calc/rolls';
import type { GameData } from '../gameData';
import type { Fragment, RarityId, SlotId, StatId } from '../types';

/** Small deterministic PRNG (mulberry32) so generated data is reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length)];

function rollValue(gd: GameData, rng: () => number, stat: StatId, rarity: RarityId): number {
  const r = gd.substatRolls[stat]![rarity]!;
  const steps = Math.round((r.max - r.min) / r.step);
  return Math.round((r.min + Math.floor(rng() * (steps + 1)) * r.step) * 1000) / 1000;
}

export interface GenerateOptions {
  count: number;
  seed: number;
  slots?: SlotId[];
  sets?: string[];
  rarityWeights?: Partial<Record<RarityId, number>>;
  levels?: 'random' | 'max';
  idPrefix?: string;
  sourceKind?: Fragment['source']['kind'];
}

/**
 * Generate fragments that follow every published rule (slot main stats, sub-stat pool, no duplicates,
 * sub-stat count and roll totals by level, discrete roll values). Main stats at intermediate levels use
 * the interpolated estimate. Used for tests and the optional sample inventory.
 */
export function generateFragments(gd: GameData, opts: GenerateOptions): Fragment[] {
  const rng = seededRandom(opts.seed);
  const slots = opts.slots ?? gd.slots.map((s) => s.id);
  const sets = opts.sets ?? gd.sets.map((s) => s.id);
  const weights = { uncommon: 1, rare: 2, legendary: 7, ...(opts.rarityWeights ?? {}) };
  const totalW = weights.uncommon + weights.rare + weights.legendary;
  const now = new Date(Date.UTC(2026, 9, 12)).toISOString();
  const out: Fragment[] = [];
  for (let n = 0; n < opts.count; n++) {
    const slot = pick(rng, slots);
    const slotDef = gd.slotById[slot];
    const x = rng() * totalW;
    const rarity: RarityId = x < weights.uncommon ? 'uncommon' : x < weights.uncommon + weights.rare ? 'rare' : 'legendary';
    const rDef = gd.rarityById[rarity];
    const level = opts.levels === 'max' ? rDef.maxLevel : Math.floor(rng() * (rDef.maxLevel + 1));
    const mainStat = pick(rng, slotDef.mainStats);
    const mainValue = mainStatValueAt(gd, mainStat, rarity, level)!.value;
    const pool = gd.substatPool.filter((s) => s !== mainStat);
    const subCount = expectedSubstatCount(gd, rarity, level);
    const chosen: StatId[] = [];
    while (chosen.length < subCount) {
      const s = pick(rng, pool);
      if (!chosen.includes(s)) chosen.push(s);
    }
    const rolls = chosen.map(() => 1);
    let extra = rDef.startingSubstats + level - subCount;
    while (extra-- > 0) rolls[Math.floor(rng() * rolls.length)]++;
    const substats = chosen.map((stat, i) => {
      let v = 0;
      for (let k = 0; k < rolls[i]; k++) v += rollValue(gd, rng, stat, rarity);
      return { stat, value: Math.round(v * 10) / 10 };
    });
    out.push({
      id: `${opts.idPrefix ?? 'gen'}-${opts.seed}-${n}`,
      slot,
      setId: pick(rng, sets),
      rarity,
      level,
      mainStat: { stat: mainStat, value: mainValue },
      substats,
      locked: false,
      favorite: false,
      equippedBy: null,
      reservedFor: null,
      tags: opts.sourceKind === 'sample' ? ['sample'] : [],
      notes: '',
      source: { kind: opts.sourceKind ?? 'manual', at: now },
      createdAt: now,
      updatedAt: now,
    });
  }
  return out;
}
