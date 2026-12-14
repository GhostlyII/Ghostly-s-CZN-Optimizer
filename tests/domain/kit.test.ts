import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { checkedValue, componentsFromMix, effectValue, withPotential7 } from '@/domain/calc/kit';
import { conditionalFromSets, fillWeightedBasis, makeEvaluator, NO_CONDITIONAL, type ObjectiveConfig } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import type { CharacterState } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const p7 = (cid: string) => gd.gameTables!.potential7[cid];

describe('Potential 7 from the game tables', () => {
  it('reads every character, with thresholds as the game text says', () => {
    expect(Object.keys(gd.gameTables!.potential7)).toHaveLength(41); // 40 + Dahlia (2026-12-01)
    expect(p7('hugo').text).toContain('700 or higher');
    expect(p7('hugo').effects.map((e) => [e.check, e.threshold, e.add ?? null, e.perExcess ?? null, e.max ?? null])).toEqual([
      ['atk', 700, 4, null, null],
      ['atk', 700, null, 0.02, 8],
    ]);
    expect(p7('anika').effects).toEqual([expect.objectContaining({ check: 'atk', threshold: 500, add: 10, target: { kind: 'stat', stat: 'atkPct' } })]);
    expect(p7('veronica').effects[0].target).toMatchObject({ kind: 'skill' });
  });

  it("Hugo: nothing below 700 ATK, +4% at 700, +1% per full 50 above, +12% at most (steps as the text says)", () => {
    const total = (atk: number) => p7('hugo').effects.reduce((s, e) => s + effectValue(e, atk), 0);
    expect(total(699)).toBe(0);
    expect(total(700)).toBe(4);
    expect(total(750)).toBeCloseTo(5, 9);
    expect(total(725)).toBe(4);
    expect(total(749)).toBe(4);
    // Sereniel: +10% at 20% Crit, +5% more at 40% (one step of 20).
    const ser = (cr: number) => p7('sereniel').effects.reduce((s, e) => s + effectValue(e, cr), 0);
    expect([19, 20, 39.9, 40, 60].map(ser)).toEqual([0, 10, 10, 15, 15]);
    expect(total(1100)).toBeCloseTo(12, 9);
    expect(total(1400)).toBeCloseTo(12, 9);
  });

  it('checks the Details-page value: a partner % passive does not unlock it, and ATK is rounded like the screen', () => {
    const st: CharacterState = { ...defaultCharacterState(gd, 'hugo'), partner: { name: 'p', atk: 0, def: 0, hp: 0, atkPct: 20, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 } };
    const p = prepareCharacter(gd, 'hugo', st, settings);
    const f = { ...computeBuildStats(gd, p, []).finals };
    f.atk = 690 * 1.2; // 828 in combat, but 690 on the Details page
    expect(checkedValue(p, f, 'atk')).toBe(690);
    expect(withPotential7(p, f, p.potential7!).finals.extraDmg).toBe(f.extraDmg);
    f.atk = 699.6 * 1.2;
    expect(checkedValue(p, f, 'atk')).toBe(700);
    expect(withPotential7(p, f, p.potential7!).finals.extraDmg).toBeCloseTo(f.extraDmg + 4, 9);
  });

  it("Anika: +10% ATK in the Potential % bracket at 500 ATK; switched off with Potential 7 at level 0", () => {
    const p = prepareCharacter(gd, 'anika', undefined, settings);
    const f = computeBuildStats(gd, p, []).finals;
    const at = { ...f, atk: 520 };
    const inner = p.partnerFlatScaled ? p.base.atk + p.partner.atk : p.base.atk;
    expect(withPotential7(p, at, p.potential7!).finals.atk).toBeCloseTo(520 + inner * 0.1, 9);
    expect(withPotential7(p, { ...f, atk: 499 }, p.potential7!).finals.atk).toBe(499);
    const off = prepareCharacter(gd, 'anika', { ...defaultCharacterState(gd, 'anika'), potentialLevels: { ...defaultCharacterState(gd, 'anika').potentialLevels, '7': 0 } }, settings);
    expect(off.potential7).toEqual([]);
  });
});

describe('kit damage', () => {
  it('splits the damage mix into parts that add up to 100%', () => {
    const parts = componentsFromMix({ extraAttack: 0.1, dot: 0.6, agony: 0.4 });
    expect(parts.map((c) => [c.id, Number(c.share.toFixed(6))])).toEqual([['direct', 0.3], ['extra', 0.1], ['dot', 0.2], ['agony', 0.4]]);
    // Sliders above 100% in total are scaled down.
    expect(componentsFromMix({ extraAttack: 0.8, dot: 0.8 }).reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 9);
  });

  it("jumps when Hugo's ATK reaches 700 (Extra Attacks get +4% Extra DMG)", () => {
    const p = prepareCharacter(gd, 'hugo', undefined, settings);
    const cfg: ObjectiveConfig = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 0.9, dot: 0 }, uptimes: {}, weights: {} };
    const ev = makeEvaluator(gd.formulas, p, cfg);
    const f = computeBuildStats(gd, p, []).finals;
    const at = (atk: number) => ev.score({ ...f, atk }, NO_CONDITIONAL);
    const below = at(699.4);
    const above = at(700);
    // Without the node the step would be only the ATK ratio.
    expect(above / below).toBeGreaterThan((700 / 699.4) * 1.02);
  });

  it("lifts Veronica's Ballistas (her Extra Attack share) by Potential 7: +5% at 700 ATK, +15% at 1100", () => {
    const p = prepareCharacter(gd, 'veronica', undefined, settings);
    const cfg: ObjectiveConfig = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 1, dot: 0 }, uptimes: {}, weights: {} };
    const ev = makeEvaluator(gd.formulas, p, cfg);
    const off = makeEvaluator(gd.formulas, { ...p, potential7: [] }, cfg);
    const f = computeBuildStats(gd, p, []).finals;
    const ratio = (atk: number) => ev.score({ ...f, atk }, NO_CONDITIONAL) / off.score({ ...f, atk }, NO_CONDITIONAL);
    expect(ratio(699)).toBeCloseTo(1, 9);
    expect(ratio(700)).toBeCloseTo(1.05, 9);
    expect(ratio(739)).toBeCloseTo(1.05, 9);
    expect(ratio(740)).toBeCloseTo(1.06, 9);
    expect(ratio(1100)).toBeCloseTo(1.15, 9);
    expect(ratio(1300)).toBeCloseTo(1.15, 9);
    // Card bonuses on single non-Extra cards (Chizuru's Bind cards) are not applied: their share is unknown.
    const ch = prepareCharacter(gd, 'chizuru', undefined, settings);
    const chEv = makeEvaluator(gd.formulas, ch, { ...cfg, damageMix: { extraAttack: 0.2, dot: 0 } });
    const chOff = makeEvaluator(gd.formulas, { ...ch, potential7: [] }, { ...cfg, damageMix: { extraAttack: 0.2, dot: 0 } });
    const cf = { ...computeBuildStats(gd, ch, []).finals, atk: 900 };
    expect(chEv.score(cf, NO_CONDITIONAL)).toBeCloseTo(chOff.score(cf, NO_CONDITIONAL), 9);
  });

  it('caps Crit Rate at 100% while a combat-only crit bonus is on, not on its average', () => {
    const p = prepareCharacter(gd, 'renoa', undefined, settings);
    const cfg: ObjectiveConfig = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 0, dot: 0 }, uptimes: {}, weights: {} };
    const ev = makeEvaluator(gd.formulas, p, cfg);
    const f = { ...computeBuildStats(gd, p, []).finals, critRate: 95, critDmg: 200 };
    // +20% Crit Rate on half the time: 95% half the time, capped 100% the other half = 97.5% on average.
    const withBlock = ev.score(f, { ...NO_CONDITIONAL, critRate: 10, critFx: [0.5, 20] });
    const atAvg = (cr: number) => ev.score({ ...f, critRate: cr }, NO_CONDITIONAL);
    expect(withBlock).toBeCloseTo(atAvg(97.5), 9);
    expect(withBlock).toBeLessThan(atAvg(100));
    // Above 100% nothing more counts.
    expect(atAvg(110)).toBeCloseTo(atAvg(100), 9);
  });

  it('REVIEW-010: guide priorities give nothing for Crit Rate above 100% (Veronica, real profile)', () => {
    const p = prepareCharacter(gd, 'veronica', undefined, settings);
    // Veronica's first build is offensive (kit damage by default); the guide basis is what this checks.
    const cfg = { ...defaultOptimizerConfig(gd, 'veronica', gd.profilesByCharacter.veronica[0]).objective, basis: 'guide' as const };
    const ev = makeEvaluator(gd.formulas, p, cfg);
    const f = computeBuildStats(gd, p, []).finals;
    expect(ev.score({ ...f, critRate: 110 }, NO_CONDITIONAL)).toBeCloseTo(ev.score({ ...f, critRate: 100 }, NO_CONDITIONAL), 9);
    expect(ev.score({ ...f, critRate: 90 }, NO_CONDITIONAL)).toBeLessThan(ev.score({ ...f, critRate: 100 }, NO_CONDITIONAL));
    // A combat-only +20% half the time at 95% counts as 97.5%, like gear Crit Rate of 97.5%.
    expect(ev.score({ ...f, critRate: 95 }, { ...NO_CONDITIONAL, critRate: 10, critFx: [0.5, 20] })).toBeCloseTo(ev.score({ ...f, critRate: 97.5 }, NO_CONDITIONAL), 9);
  });

  it('REVIEW-010: a redundant extra crit bonus cannot lower the score (each effect keeps its own uptime)', () => {
    const p = { ...prepareCharacter(gd, 'renoa', undefined, settings), potential7: [] };
    const cfg: ObjectiveConfig = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 0, dot: 0 }, uptimes: {}, weights: {} };
    const ev = makeEvaluator(gd.formulas, p, cfg);
    const f = { ...computeBuildStats(gd, p, []).finals, critRate: 80, critDmg: 200 };
    // +20 always on caps 80% at 100%; another +20 on 10% of the time changes nothing.
    const always = ev.score(f, { ...NO_CONDITIONAL, critRate: 20, critFx: [1, 20] });
    const both = ev.score(f, { ...NO_CONDITIONAL, critRate: 22, critFx: [1, 20, 0.1, 20] });
    const at100 = ev.score({ ...f, critRate: 100 }, NO_CONDITIONAL);
    expect(always).toBeCloseTo(at100, 9);
    expect(both).toBeCloseTo(at100, 9);
    // Nested states keep each uptime: 60% base, +20 for half the time, +30 for a fifth of it:
    // 0.5 at 60%, 0.3 at 80%, 0.2 at 100% (capped from 110%) = 74%.
    const nested = ev.score({ ...f, critRate: 60 }, { ...NO_CONDITIONAL, critRate: 16, critFx: [0.2, 30, 0.5, 20] });
    expect(nested).toBeCloseTo(ev.score({ ...f, critRate: 74 }, NO_CONDITIONAL), 9);
  });

  it("REVIEW-010: the partner's combat-only crit is capped per state too, not on its average", () => {
    const p = { ...prepareCharacter(gd, 'renoa', undefined, settings), potential7: [], combatBonuses: [{ key: 'partner:x#0', partnerName: 'x', stat: 'critRate' as const, value: 20, known: true, defaultUptime: 0.5, condition: '' }] };
    const cfg: ObjectiveConfig = { kind: 'weighted', basis: 'kit', scaling: 'atk', damageMix: { extraAttack: 0, dot: 0 }, uptimes: {}, weights: {} };
    const f = { ...computeBuildStats(gd, p, []).finals, critRate: 95, critDmg: 200 };
    const withPartner = makeEvaluator(gd.formulas, p, cfg).score(f, NO_CONDITIONAL);
    const at975 = makeEvaluator(gd.formulas, { ...p, combatBonuses: [] }, cfg).score({ ...f, critRate: 97.5 }, NO_CONDITIONAL);
    expect(withPartner).toBeCloseTo(at975, 9);
  });

  it('stays exact with guide priorities when Crit Rate reaches the cap', () => {
    const inv = generateFragments(gd, { count: 34, seed: 4300, levels: 'max', sets: ['black-wing', 'executioners-tool', 'conquerors-aspect', 'line-of-justice'] });
    const st = { ...defaultCharacterState(gd, 'renoa'), extra: { ...defaultCharacterState(gd, 'renoa').extra, critRate: 70 } };
    const cfg = defaultOptimizerConfig(gd, 'renoa', gd.profilesByCharacter.renoa[0]);
    cfg.objective = { ...cfg.objective, basis: 'guide', weights: { critRate: 1, critDmg: 0.8, atk: 0.5 } };
    cfg.pool = defaultPoolOptions();
    cfg.constraints = [];
    cfg.setRequirement = { mode: 'any' };
    cfg.topN = 8;
    const req = buildSearchRequest(gd, 'renoa', st, settings, cfg, buildCandidatePool(inv, 'renoa', cfg.pool), 'cap');
    const report = runSearch(req);
    const brute = bruteForceTopN(gd, req, inv);
    expect(report.proven).toBe(true);
    report.results.forEach((r, i) => expect(r.score).toBeCloseTo(brute[i].score, 6));
    // Near the cap: the best build stops short of wasting Crit Rate above 100%.
    expect(report.results[0].finals.critRate).toBeGreaterThan(90);
    expect(report.results[0].finals.critRate).toBeLessThanOrEqual(100 + 3.4);
  });

  for (const kind of ['weighted', 'damage'] as const)
    it(`stays exact for Hugo across the 700 ATK threshold (${kind})`, () => {
      const inv = generateFragments(gd, { count: 40, seed: 4100, levels: 'max', sets: ['black-wing', 'executioners-tool', 'line-of-justice', 'cursed-corpse', 'conquerors-aspect'] });
      const cfg = defaultOptimizerConfig(gd, 'hugo', gd.profileById['hugo--game']);
      cfg.objective = { ...cfg.objective, kind };
      cfg.pool = defaultPoolOptions();
      cfg.constraints = [];
      cfg.setRequirement = { mode: 'any' };
      cfg.topN = 8;
      const st = defaultCharacterState(gd, 'hugo');
      const req = buildSearchRequest(gd, 'hugo', st, settings, cfg, buildCandidatePool(inv, 'hugo', cfg.pool), `hugo-${kind}`);
      const report = runSearch(req);
      const brute = bruteForceTopN(gd, req, inv);
      expect(report.proven).toBe(true);
      expect(report.results.map((r) => r.score)).toHaveLength(brute.length);
      report.results.forEach((r, i) => expect(r.score).toBeCloseTo(brute[i].score, 6));
      // The search really crosses the threshold: Hugo has under 700 ATK without gear, the best build has more.
      const atkOf = (ids: Record<string, string | undefined>) => {
        const frags = Object.values(ids).map((id) => inv.find((f) => f.id === id)!);
        return checkedValue(req.prepared, computeBuildStats(gd, req.prepared, frags).finals, 'atk');
      };
      expect(atkOf(report.results[0].itemIds)).toBeGreaterThanOrEqual(700);
      expect(checkedValue(req.prepared, computeBuildStats(gd, req.prepared, []).finals, 'atk')).toBeLessThan(700);
      // Re-scoring a result through the screens' path gives the same value.
      const frags = Object.values(report.results[0].itemIds).map((id) => inv.find((f) => f.id === id)!);
      const stats = computeBuildStats(gd, req.prepared, frags);
      expect(makeEvaluator(req.formulas, req.prepared, req.objective).score(stats.finals, conditionalFromSets(stats.sets.active, req.objective))).toBeCloseTo(report.results[0].score, 6);
    });
});

describe("supports per the guides' team roles", () => {
  it('lists supports (a support role, not a damage dealer) and starts them on their Support build and guide priorities', () => {
    for (const cid of ['tiphera', 'cassius', 'orlea', 'anika', 'mika', 'nia', 'rei', 'adelheid']) expect(gd.supportCharacters, cid).toContain(cid);
    for (const cid of ['hugo', 'olga', 'renoa', 'nine']) expect(gd.supportCharacters, cid).not.toContain(cid);
    for (const cid of ['tiphera', 'cassius', 'orlea']) {
      const first = gd.profilesByCharacter[cid][0];
      expect(first.role, cid).toBe('support');
      expect(first.source, cid).toBe('game-files'); // the game's own build (game round, 2026-12-05)
      expect(defaultOptimizerConfig(gd, cid, first).objective.basis, cid).toBe('guide');
    }
    expect(defaultOptimizerConfig(gd, 'hugo', gd.profilesByCharacter.hugo[0]).objective.basis).toBe('kit');
    // Anika stays a team support, but her only build is a DPS build: kit damage (the owner, 2026-11-04 answer 1).
    expect(gd.profilesByCharacter.anika[0].role).toBe('dps-atk');
    expect(defaultOptimizerConfig(gd, 'anika', gd.profilesByCharacter.anika[0]).objective.basis).toBe('kit');
  });

  it('fills the basis of settings saved before 5.0.10 from the same rule', () => {
    const cfg = (crit: number) => ({ objective: { kind: 'weighted', weights: { critRate: crit } } });
    const out = fillWeightedBasis(gd, { optimizerConfigs: { tiphera: cfg(1), hugo: cfg(0), olga: { objective: { kind: 'weighted', basis: 'guide', weights: {} } } }, characters: {}, customProfiles: [] })!;
    expect((out.tiphera as { objective: ObjectiveConfig }).objective.basis).toBe('guide');
    expect((out.hugo as { objective: ObjectiveConfig }).objective.basis).toBe('kit');
    expect((out.olga as { objective: ObjectiveConfig }).objective.basis).toBe('guide');
    expect(fillWeightedBasis(gd, { optimizerConfigs: { olga: { objective: { kind: 'weighted', basis: 'kit', weights: {} } } }, characters: {}, customProfiles: [] })).toBeNull();
  });
});
