import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { bundledGameData } from '@/domain/gameData';
import { computeBuildStats, defaultCharacterState, elementStatFor } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import { setDamagePool } from '@/domain/relics/advisorBuild';
import { GENERIC_DAMAGE_CRIT, GENERIC_DMG_POOL } from '@/domain/relics/kitGain';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

/** The numbers GENERIC_DMG_POOL comes from: the optimizer's best build per damage dealer on a fixed sample inventory (same generator as "Load sample inventory"). */
export function sampleBuildPools(): { id: string; extraDmg: number; element: number; sets: number; other: number }[] {
  const inventory = generateFragments(gd, { count: 400, seed: 20261212, levels: 'max' }).map((f, i) => ({ ...f, id: `g${i}` }));
  const out: { id: string; extraDmg: number; element: number; sets: number; other: number }[] = [];
  for (const ch of gd.characters) {
    const profile = (gd.profilesByCharacter[ch.id] ?? [])[0];
    if (!profile || !profile.role.startsWith('dps')) continue;
    const cfg = defaultOptimizerConfig(gd, ch.id, profile);
    cfg.topN = 1;
    const st = defaultCharacterState(gd, ch.id);
    const pool = buildCandidatePool(inventory, ch.id, cfg.pool);
    const req = buildSearchRequest(gd, ch.id, st, settings, cfg, pool, `g-${ch.id}`);
    const best = runSearch(req).results[0];
    if (!best) continue;
    const frags = Object.values(best.itemIds).map((id) => inventory.find((f) => f.id === id)!);
    const stats = computeBuildStats(gd, req.prepared, frags);
    out.push({ id: ch.id, extraDmg: stats.finals.extraDmg, element: stats.finals[elementStatFor(ch.attribute)] ?? 0, sets: setDamagePool(stats.sets.active, ch.attribute).pool, other: req.prepared.relicDamageAmount ?? 0 });
  }
  return out;
}

describe('2026-12-12: the generic build', () => {
  it('a damage dealer has 50% Crit Chance and 200% Crit DMG', () => {
    expect(GENERIC_DAMAGE_CRIT).toEqual({ critRate: 50, critDmg: 200 });
  });
  it('GENERIC_DMG_POOL is the median set Damage Amount + other Damage Amount (relics) of the sample inventory builds (Extra DMG and element DMG are separate multipliers, not in it) (rounded to a whole percent)', () => {
    const rows = sampleBuildPools();
    expect(rows.length).toBeGreaterThan(10);
    const med = { extraDmg: median(rows.map((r) => r.extraDmg)), element: median(rows.map((r) => r.element)), sets: median(rows.map((r) => r.sets)), other: median(rows.map((r) => r.other)), total: median(rows.map((r) => r.sets + r.other)) };
    if (process.env.POOL_OUT) writeFileSync(process.env.POOL_OUT, JSON.stringify({ n: rows.length, med, rows }, null, 1));
    expect(GENERIC_DMG_POOL).toBe(Math.round(med.total));
  });
});
