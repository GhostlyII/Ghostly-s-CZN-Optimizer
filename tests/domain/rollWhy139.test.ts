import { describe, expect, it } from 'vitest';
import { conditionalFromSets, damageParts, defaultObjectiveConfig, type ObjectiveConfig } from '@/domain/calc/objectives';
import { meanRoll } from '@/domain/calc/rolls';
import { rollWorth } from '@/domain/calc/scoreExplain';
import { computeBuildStats, defaultCharacterState, finalStatsFromVec, prepareCharacter } from '@/domain/calc/stats';
import { I } from '@/domain/calc/vectors';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS, type Fragment } from '@/domain/types';

// 5.0.139: every roll row carries a "why" sentence built from the same inputs as the row.
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const sample = generateFragments(gd, { count: 120, seed: 139, levels: 'max' });
const best = (frags: Fragment[]) => SLOT_IDS.map((s) => frags.find((f) => f.slot === s && f.rarity === 'legendary')).filter((f): f is Fragment => !!f);
const setup = (cid = 'haru', profileId?: string) => {
  const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, []);
  const profile = profileId ? gd.profileById[profileId] : gd.profilesByCharacter[cid][0];
  const cfg = defaultObjectiveConfig(gd, profile, gd.characterById[cid].attribute);
  const st = computeBuildStats(gd, p, best(sample));
  return { p, cfg, st, cond: conditionalFromSets(st.sets.active, cfg) };
};
const why = (rows: ReturnType<typeof rollWorth>, stat: string) => rows.find((r) => r.stat === stat)!.why;
const n = (v: number, d = 2) => String(Number(v.toFixed(d)));

describe('roll worth "why" (5.0.139)', () => {
  it('ATK% grows base + partner Attack only; flat ATK adds its roll; both name the outer bonus', () => {
    const { p, cfg, st, cond } = setup();
    const shaped = { ...p, base: { ...p.base, atk: 1000 }, partner: { ...p.partner, atk: 200, atkPct: 0 }, extra: { ...p.extra, atkPct: 0 }, partnerFlatScaled: true };
    const pct = meanRoll('atkPct');
    const flatRoll = meanRoll('atkFlat');
    expect(pct).toBeGreaterThan(0);
    // The real Attack gain of one roll, measured with the stat formula (outer bonus is 0 here, so it is also the gain before the outer bonus).
    const gain = (stat: 'atkPct' | 'atkFlat', amount: number) => {
      const v = Float64Array.from(st.gearVec);
      v[I[stat]] += amount;
      return finalStatsFromVec(shaped, v).atk - finalStatsFromVec(shaped, st.gearVec).atk;
    };
    const rows = rollWorth(gd, shaped, cfg, st.gearVec, cond);
    expect(why(rows, 'atkPct')).toBe(`Grows base + partner Attack (1200) only: +${n(gain('atkPct', pct), 1)} Attack.`);
    expect(why(rows, 'atkFlat')).toBe(`+${n(gain('atkFlat', flatRoll))} Attack.`);
    // not scaled: the partner's flat Attack stays out of the base
    const unscaled = { ...shaped, partnerFlatScaled: false };
    const vU = Float64Array.from(st.gearVec);
    vU[I.atkPct] += pct;
    const realU = finalStatsFromVec(unscaled, vU).atk - finalStatsFromVec(unscaled, st.gearVec).atk;
    expect(why(rollWorth(gd, unscaled, cfg, st.gearVec, cond), 'atkPct')).toBe(`Grows base Attack (1000) only: +${n(realU, 1)} Attack.`);
    // outer bonus (partner % and other bonuses) is named after the number
    const outer = rollWorth(gd, { ...shaped, partner: { ...shaped.partner, atkPct: 10 } }, cfg, st.gearVec, cond);
    expect(why(outer, 'atkFlat')).toBe(`+${n(flatRoll)} Attack, then +10% from partner and other bonuses.`);
    expect(why(outer, 'atkPct')).toContain(', then +10% from partner and other bonuses.');
    // a damage goal does not count HP; a Max HP goal does, with the same pattern
    expect(why(rows, 'hpPct')).toBe('This goal does not count HP.');
    expect(why(rollWorth(gd, shaped, { ...cfg, kind: 'hp' }, st.gearVec, cond), 'hpPct')).toMatch(/^Grows base \+ partner HP \(\d+\) only: \+[\d.]+ HP/);
  });

  it('Crit Chance names the build\'s Crit DMG; Crit DMG names the share of hits that crit; both are the numbers Crit balance shows', () => {
    const { p, cfg, st, cond } = setup();
    // A partner that adds 20% Crit Chance in combat, a set-like +15 Crit DMG in combat, and low gear so nothing is capped.
    const withPartner = { ...p, combatBonuses: [{ key: 'x', partnerName: 'T', stat: 'critRate', value: 20, defaultUptime: 1 } as never] };
    const cfgP = { ...cfg, uptimes: { ...cfg.uptimes, x: 1 } };
    const low = Float64Array.from(st.gearVec);
    low[I.critRate] = 0;
    const lowCond = { ...cond, critRate: 0, critFx: [], critDmg: 15 };
    const rows = rollWorth(gd, withPartner, cfgP, low, lowCond);
    const cr = rows.find((r) => r.stat === 'critRate')!;
    const cd = rows.find((r) => r.stat === 'critDmg')!;
    expect(cr.zeroReason).toBeUndefined();
    const screen = finalStatsFromVec(withPartner, low);
    const cb = { critRate: cr.critChance!, critDmg: cr.critDmg! };
    // the rows carry the combat numbers (partner + set bonus included), not the screen finals
    expect(cb.critRate).toBeGreaterThanOrEqual(screen.critRate + 20 - 1e-6);
    expect(cb.critDmg).toBeGreaterThanOrEqual(screen.critDmg + 15 - 1e-6);
    expect(cb.critRate).toBeLessThan(100);
    // and the why texts print exactly those numbers
    expect(cr.why).toBe(`Only crit hits gain; Crit DMG is ${n(cb.critDmg, 1)}%.`);
    expect(cd.why).toBe(`Only crit hits gain (${n(cb.critRate, 1)}% of hits).`);
    // at the cap the row says so
    const capped = Float64Array.from(st.gearVec);
    capped[I.critRate] += 200;
    expect(why(rollWorth(gd, p, cfg, capped, cond), 'critRate')).toMatch(/already at the 100% cap/);
  });

  it('DoT and Extra rows give the damage shares of the same split the Details card shows', () => {
    const { p, cfg: base, st, cond } = setup();
    // A goal where DoT and Extra DMG% carry weight, so their rows are really worth something.
    const cfg: ObjectiveConfig = { ...base, weights: { ...base.weights, dotDmg: 1, extraDmg: 1 }, damageMix: { ...base.damageMix, dot: 0.4, extraAttack: 0.2, agony: 0 } };
    const rows = rollWorth(gd, p, cfg, st.gearVec, cond);
    expect(rows.find((r) => r.stat === 'dotDmg')!.delta).toBeGreaterThan(0);
    expect(rows.find((r) => r.stat === 'extraDmg')!.delta).toBeGreaterThan(0);
    const parts = damageParts(gd.formulas, p, cfg, st.finals, cond);
    const pctOf = (id: string) => Math.round(parts.find((x) => x.id === id)!.share * 100);
    expect(pctOf('dot')).toBeGreaterThan(0);
    expect(why(rows, 'dotDmg')).toBe(`Adds to the ${n(st.finals.dotDmg, 1)}% you have; only DoT damage (${pctOf('dot')}% of this build's damage) gains.`);
    expect(why(rows, 'extraDmg')).toBe(`Adds to the ${n(st.finals.extraDmg, 1)}% you have; only Extra Attack damage (${pctOf('extra')}% of this build's damage) gains.`);
  });

  it('with Agony the DoT row names both Details rows, rounded as Details shows them', () => {
    const { p, cfg: base, st, cond } = setup();
    const cfg: ObjectiveConfig = { ...base, weights: { ...base.weights, dotDmg: 1 }, damageMix: { ...base.damageMix, dot: 0.5, extraAttack: 0.1, agony: 0.2 } };
    const parts = damageParts(gd.formulas, p, cfg, st.finals, cond);
    const dot = Math.round(parts.find((x) => x.id === 'dot')!.share * 100);
    const agony = Math.round(parts.find((x) => x.id === 'agony')!.share * 100);
    expect(agony).toBeGreaterThan(0);
    expect(why(rollWorth(gd, p, cfg, st.gearVec, cond), 'dotDmg')).toBe(`Adds to the ${n(st.finals.dotDmg, 1)}% you have; only DoT and Agony damage (${dot}% + ${agony}% of this build's damage) gains.`);
  });

  it('a guide goal weighs by the guide and describes no damage mechanism', () => {
    const { p, cfg: base, st, cond } = setup('cassius');
    const cfg: ObjectiveConfig = { ...base, kind: 'weighted', basis: 'guide' }; // a support's weighted goal on the build's stat order (Cassius opens on Shield / Heal now)
    const rows = rollWorth(gd, p, cfg, st.gearVec, cond);
    const weighed = rows.filter((r) => r.delta > 1e-9);
    expect(weighed.length).toBeGreaterThan(0);
    for (const r of weighed) expect(r.why).toBe("The guide's stat order weighs this stat; damage is not computed for this goal.");
    expect(rows.some((r) => /crit hits|damage \(|Grows base/.test(r.why))).toBe(false);
  });

  it('a Shield goal leaves the damage share out', () => {
    const { p, cfg, st, cond } = setup('cassius');
    const rows = rollWorth(gd, p, { ...cfg, kind: 'shield' as const }, st.gearVec, cond);
    for (const r of rows) expect(r.why.length).toBeGreaterThan(0);
    expect(rows.some((r) => /% of this build's damage/.test(r.why))).toBe(false);
  });
});
