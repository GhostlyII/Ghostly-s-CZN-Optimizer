import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { conditionalFromSets, makeEvaluator, NO_CONDITIONAL, partnerCombat } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, partnerUptimeKey, prepareCharacter } from '@/domain/calc/stats';
import { uptimeKey } from '@/domain/calc/sets';
import { generateFragments } from '@/domain/inventory/sample';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import type { PartnerInstance } from '@/domain/types';

const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const now = new Date(Date.UTC(2026, 9, 14)).toISOString();
const partner = (partnerId: string, limitBreak = 0): PartnerInstance => ({ id: `p-${partnerId}`, partnerId, level: 60, ascend: 5, limitBreak, locked: false, notes: '', createdAt: now, updatedAt: now });
const withPartner = (cid: string, inst: PartnerInstance) => ({ ...defaultCharacterState(gd, cid), partnerInstanceId: inst.id });

describe('combat-only bonuses', () => {
  it("reads the partner's crit bonus from its passive at its limit break, times stacks", () => {
    const emilie = prepareCharacter(gd, 'olga', withPartner('olga', partner('emilie')), settings, [partner('emilie')]);
    expect(emilie.combatBonuses).toEqual([expect.objectContaining({ key: partnerUptimeKey('emilie', 0), stat: 'critRate', value: 10, known: true, defaultUptime: 0.7 })]);
    // Serithea: an always-on crit chance on attack cards, and +CDmg% per crit hit up to 5 stacks.
    const s = prepareCharacter(gd, 'renoa', withPartner('renoa', partner('serithea', 2)), settings, [partner('serithea', 2)]);
    expect(s.combatBonuses.map((b) => [b.stat, b.value])).toEqual([['critRate', 12], ['critDmg', 20]]);
    // Emilie's higher limit breaks come from the game's passive table: E3 = +18% Crit Chance.
    const e3 = prepareCharacter(gd, 'olga', withPartner('olga', partner('emilie', 3)), settings, [partner('emilie', 3)]);
    expect(e3.combatBonuses[0]).toMatchObject({ value: 18, known: true });
    // No partner, no bonus.
    expect(prepareCharacter(gd, 'olga', undefined, settings).combatBonuses).toEqual([]);
  });

  it('counts partner crit at its uptime, and not at all when switched off', () => {
    const p = prepareCharacter(gd, 'olga', withPartner('olga', partner('emilie')), settings, [partner('emilie')]);
    const cfg = defaultOptimizerConfig(gd, 'olga', gd.profileById['olga--game']).objective;
    expect(partnerCombat(p, cfg).critRate).toBeCloseTo(7, 9);
    expect(partnerCombat(p, { kind: cfg.kind, uptimes: { ...cfg.uptimes, [partnerUptimeKey('emilie', 0)]: 0 } }).critRate).toBe(0);
    // In expected kit damage it raises damage like Crit Rate does.
    const exp = { ...cfg, kind: 'weighted' as const, basis: 'kit' as const };
    const on = makeEvaluator(gd.formulas, p, exp);
    const off = makeEvaluator(gd.formulas, p, { ...exp, uptimes: { ...exp.uptimes, [partnerUptimeKey('emilie', 0)]: 0 } });
    expect(on.score(on.baseline, NO_CONDITIONAL)).toBeGreaterThan(off.score(off.baseline, NO_CONDITIONAL));
    // One critical hit (Damage) does not depend on Crit Rate.
    const dmg = { ...cfg, kind: 'damage' as const };
    const dOn = makeEvaluator(gd.formulas, p, dmg);
    const dOff = makeEvaluator(gd.formulas, p, { ...dmg, uptimes: { ...dmg.uptimes, [partnerUptimeKey('emilie', 0)]: 0 } });
    expect(dOn.score(dOn.baseline, NO_CONDITIONAL)).toBeCloseTo(dOff.score(dOff.baseline, NO_CONDITIONAL), 9);
  });

  it('counts combat-only set bonuses in guide-basis Weighted stats: crit as crit, damage as attribute DMG%', () => {
    const p = prepareCharacter(gd, 'olga', undefined, settings);
    const cfg = { ...defaultOptimizerConfig(gd, 'olga', gd.profileById['olga--game']).objective, kind: 'weighted' as const, basis: 'guide' as const, weights: { critDmg: 1, instinctDmg: 0.5 }, damageMix: { extraAttack: 0, dot: 0.5 } };
    const ev = makeEvaluator(gd.formulas, p, cfg);
    const frags = (['shock', 'suppression', 'denial', 'ideal'] as const).map((slot, i) => generateFragments(gd, { count: 1, seed: 3 + i, slots: [slot], sets: ['sanguine-thorn'], levels: 'max' })[0]);
    const st = computeBuildStats(gd, p, frags);
    expect(st.sets.active.map((a) => a.setId)).toEqual(['sanguine-thorn']);
    const cond = conditionalFromSets(st.sets.active, cfg);
    const u0 = cfg.uptimes[uptimeKey('sanguine-thorn', 0)];
    const u1 = cfg.uptimes[uptimeKey('sanguine-thorn', 1)];
    expect(u0).toBeGreaterThan(0);
    expect(cond.critDmg).toBeCloseTo(25 * u0, 9);
    expect(ev.score(st.finals, cond) - ev.score(st.finals, NO_CONDITIONAL)).toBeCloseTo((25 * u0 + 0.5 * 15 * u1) / 3.2, 9);
    // Damage Amount bonuses: the attribute DMG% weight per point.
    expect(ev.score(ev.baseline, { ...NO_CONDITIONAL, dmgPct: 11 }) - ev.score(ev.baseline, NO_CONDITIONAL)).toBeCloseTo((0.5 * 11) / 2.2, 9);
  });

  it('leaves the Agony share out of "+X% damage" bonuses, but not out of crit', () => {
    const cfg = { ...defaultOptimizerConfig(gd, 'olga', gd.profileById['olga--game']).objective, damageMix: { extraAttack: 0.1, dot: 0.6, agony: 0.4 } };
    const cc = gd.setById['cursed-corpse'];
    const active = [{ setId: cc.id, effects: cc.effects, multiplicity: 1 }];
    const u = cfg.uptimes[uptimeKey('cursed-corpse', 0)];
    const v = cc.effects[0].value;
    expect(conditionalFromSets(active, cfg).dmgPct).toBeCloseTo(u * 0.6 * v, 9);
    expect(conditionalFromSets(active, { ...cfg, damageMix: { ...cfg.damageMix, agony: 0 } }).dmgPct).toBeCloseTo(u * v, 9);
    // An Agony share above the DoT share counts as the whole DoT share.
    expect(conditionalFromSets(active, { ...cfg, damageMix: { ...cfg.damageMix, agony: 0.9 } }).dmgPct).toBeCloseTo(u * 0.4 * v, 9);
  });

  for (const kind of ['weighted', 'damage'] as const)
    it(`stays exact with an Agony share (${kind})`, () => {
      const inv = generateFragments(gd, { count: 30, seed: 950, levels: 'max', sets: ['cursed-corpse', 'instinctual-growth', 'black-wing', 'executioners-tool', 'sanguine-thorn'] });
      const cfg = defaultOptimizerConfig(gd, 'tressa', gd.profilesByCharacter.tressa[0]);
      cfg.pool = defaultPoolOptions();
      cfg.constraints = [];
      cfg.setRequirement = { mode: 'any' };
      cfg.topN = 5;
      cfg.objective = { ...cfg.objective, kind, weights: { ...cfg.objective.weights, [`${gd.characterById.tressa.attribute}Dmg`]: 0.8 } };
      expect(cfg.objective.damageMix.agony).toBeCloseTo(0.69, 6);
      const req = buildSearchRequest(gd, 'tressa', undefined, settings, cfg, buildCandidatePool(inv, 'tressa', cfg.pool), `ag-${kind}`);
      const report = runSearch(req);
      const brute = bruteForceTopN(gd, req, inv);
      expect(report.proven).toBe(true);
      expect(brute.length).toBe(5);
      expect(report.results).toHaveLength(brute.length);
      report.results.forEach((r, i) => expect(r.score).toBeCloseTo(brute[i].score, 6));
    });

  for (const kind of ['weighted', 'damage'] as const)
    for (let t = 0; t < 4; t++)
      it(`stays exact with a partner's combat crit (${kind} #${t})`, () => {
        const inst = partner(t % 2 ? 'emilie' : 'serithea', t);
        const inv = generateFragments(gd, { count: 30, seed: 900 + t, levels: 'max', sets: ['sanguine-thorn', 'line-of-justice', 'black-wing', 'executioners-tool', 'cursed-corpse'] });
        const cfg = defaultOptimizerConfig(gd, 'olga', gd.profileById['olga--game']);
        cfg.pool = defaultPoolOptions();
        cfg.constraints = [];
        cfg.setRequirement = { mode: 'any' };
        cfg.topN = 5;
        cfg.objective = { ...cfg.objective, kind, damageMix: { extraAttack: 0.2, dot: 0.4 } };
        const req = buildSearchRequest(gd, 'olga', withPartner('olga', inst), settings, cfg, buildCandidatePool(inv, 'olga', cfg.pool), `cb${t}`, { partners: [inst] });
        expect(req.prepared.combatBonuses.length).toBeGreaterThan(0);
        const report = runSearch(req);
        const brute = bruteForceTopN(gd, req, inv);
        expect(report.proven).toBe(true);
        expect(report.results).toHaveLength(brute.length);
        report.results.forEach((r, i) => expect(r.score).toBeCloseTo(brute[i].score, 6));
      });
});
