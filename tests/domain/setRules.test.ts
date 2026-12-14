import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { computeBuildStats, defaultCharacterState } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import { mergeReports, partitionRequest } from '@/domain/optimizer/parallel';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions, recommendedSets } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import { brokenPieces, explainSetRequirement, meetsSetRequirement, optionMet } from '@/domain/optimizer/setRules';
import type { SetRequirement } from '@/domain/optimizer/types';
import type { Fragment, SlotId } from '@/domain/types';

const gd = bundledGameData();
const size = (id: string) => gd.setById[id]?.pieces;
const BW2 = { setId: 'black-wing', pieces: 2 };
const ET2 = { setId: 'executioners-tool', pieces: 2 };
const CA4 = { setId: 'conquerors-aspect', pieces: 4 };
const ST4 = { setId: 'sanguine-thorn', pieces: 4 };
const RAINBOW = { 'black-wing': 2, 'executioners-tool': 2, 'sanguine-thorn': 1, 'prelude-to-a-hero': 1 };

describe('set rules', () => {
  it('counts pieces that give no set bonus as broken', () => {
    expect(brokenPieces(RAINBOW, size, 'perThreshold')).toBe(2);
    expect(brokenPieces({ 'sanguine-thorn': 4, 'executioners-tool': 2 }, size, 'perThreshold')).toBe(0);
    expect(brokenPieces({ 'black-wing': 4, 'executioners-tool': 2 }, size, 'perThreshold')).toBe(0);
    expect(brokenPieces({ 'black-wing': 4, 'executioners-tool': 2 }, size, 'once')).toBe(2);
    expect(brokenPieces({ 'black-wing': 3, 'executioners-tool': 3 }, size, 'perThreshold')).toBe(2);
    expect(brokenPieces({ 'no-such-set': 2 }, size, 'perThreshold')).toBe(2);
  });

  it('needs every named piece, adds up a set named twice, and needs another 2-piece bonus for "+ any 2pc"', () => {
    const opt = { label: 'x', sets: [BW2, ET2], flexPairs: 1 };
    expect(optionMet(opt, RAINBOW, size, 'perThreshold')).toBe(false);
    expect(optionMet(opt, { 'black-wing': 2, 'executioners-tool': 2, 'cursed-corpse': 2 }, size, 'perThreshold')).toBe(true);
    expect(optionMet(opt, { 'black-wing': 4, 'executioners-tool': 2 }, size, 'perThreshold')).toBe(true);
    expect(optionMet(opt, { 'black-wing': 4, 'executioners-tool': 2 }, size, 'once')).toBe(false);
    // Two pieces of a 4-piece set are not a 2-piece bonus.
    expect(optionMet(opt, { 'black-wing': 2, 'executioners-tool': 2, 'sanguine-thorn': 2 }, size, 'perThreshold')).toBe(false);
    const twice = { label: 'y', sets: [BW2, BW2] };
    expect(optionMet(twice, { 'black-wing': 2 }, size, 'perThreshold')).toBe(false);
    expect(optionMet(twice, { 'black-wing': 4 }, size, 'perThreshold')).toBe(true);
  });

  it('rejects broken pieces unless they are allowed', () => {
    const req: SetRequirement = { mode: 'options', options: [{ label: 'a', sets: [BW2, ET2] }] };
    expect(meetsSetRequirement(req, RAINBOW, size, 'perThreshold')).toBe(false);
    expect(meetsSetRequirement({ ...req, allowBroken: true }, RAINBOW, size, 'perThreshold')).toBe(true);
    expect(meetsSetRequirement(req, { 'black-wing': 2, 'executioners-tool': 2, 'tetras-authority': 2 }, size, 'perThreshold')).toBe(true);
    expect(meetsSetRequirement({ mode: 'any' }, RAINBOW, size, 'perThreshold')).toBe(true);
  });

  it('keeps the guides\' "+ any 2pc" in the default requirement, with no broken pieces', () => {
    // A build whose options leave pieces for "+ any 2pc" (the guides' Sproot Olga had three; the game's own build has one fixed option).
    const base = gd.profileById['olga--game'];
    const sets = (...ids: [string, number][]) => ids.map(([setId, pieces]) => ({ setId, pieces }));
    const withFlex = { ...base, setOptions: [
      { label: 'a', relativeScore: null, sets: sets(['sanguine-thorn', 4]), flexPairs: 0, comment: '' },
      { label: 'b', relativeScore: null, sets: sets(['executioners-tool', 4]), flexPairs: 1, comment: '' },
      { label: 'c', relativeScore: null, sets: sets(['black-wing', 4], ['executioners-tool', 2]), flexPairs: 0, comment: '' },
    ] };
    const req = recommendedSets(withFlex);
    expect(req.mode).toBe('options');
    if (req.mode !== 'options') return;
    expect(req.allowBroken).toBe(false);
    expect(req.options.map((o) => o.flexPairs ?? 0)).toEqual([0, 1, 0]);
  });
});

/** One max-level Legendary piece of this set in this slot. */
function piece(slot: SlotId, setId: string, seed: number): Fragment {
  return generateFragments(gd, { count: 1, seed, slots: [slot], sets: [setId], levels: 'max', rarityWeights: { uncommon: 0, rare: 0, legendary: 1 }, idPrefix: `${setId}-${slot}-` })[0];
}

describe('optimizer follows set requirements exactly', () => {
  const variants: { name: string; req: SetRequirement }[] = [
    { name: '2+2, no broken pieces', req: { mode: 'options', options: [{ label: 'a', sets: [BW2, ET2] }] } },
    { name: '2+2, broken pieces allowed', req: { mode: 'options', options: [{ label: 'a', sets: [BW2, ET2] }], allowBroken: true } },
    { name: '2+2 + any 2pc, broken pieces allowed', req: { mode: 'options', options: [{ label: 'a', sets: [BW2, ET2], flexPairs: 1 }], allowBroken: true } },
    { name: '4+2 or 2+2 + any 2pc', req: { mode: 'options', options: [{ label: 'a', sets: [CA4, ET2] }, { label: 'b', sets: [BW2, ET2], flexPairs: 1 }] } },
  ];
  const sets = ['black-wing', 'executioners-tool', 'cursed-corpse', 'tetras-authority', 'conquerors-aspect', 'line-of-justice'];
  /** Random cases with at least one valid build (some random inventories cannot meet a requirement at all). */
  let withBuilds = 0;
  for (const stacking of ['default', 'once'] as const)
    variants.forEach((v, vi) => {
      for (let t = 0; t < 3; t++) {
        it(`${v.name}, stacking "${stacking}" #${t}`, () => {
          const characterId = ['renoa', 'nine', 'olga'][t];
          const inventory = generateFragments(gd, { count: 32, seed: 7100 + vi * 10 + t + (stacking === 'once' ? 500 : 0), sets, levels: 'max' });
          const cfg = defaultOptimizerConfig(gd, characterId, null);
          cfg.pool = defaultPoolOptions();
          cfg.constraints = [];
          cfg.setRequirement = v.req;
          cfg.topN = 5;
          const pool = buildCandidatePool(inventory, characterId, cfg.pool);
          const req = buildSearchRequest(gd, characterId, defaultCharacterState(gd, characterId), { critModel: 'default', setBonusStacking: stacking }, cfg, pool, `s${vi}${t}`);
          const report = runSearch(req);
          const brute = bruteForceTopN(gd, req, inventory);
          expect(report.proven).toBe(true);
          if (brute.length) withBuilds++;
          expect(report.results).toHaveLength(brute.length);
          report.results.forEach((r, i) => {
            expect(r.score).toBeCloseTo(brute[i].score, 6);
            const frags = Object.values(r.itemIds).map((id) => inventory.find((f) => f.id === id)!);
            expect(meetsSetRequirement(v.req, computeBuildStats(gd, req.prepared, frags).sets.counts, size, req.prepared.stacking)).toBe(true);
          });
          // The multi-thread split agrees.
          const parts = partitionRequest(req, 3, 1);
          if (parts) {
            const merged = mergeReports(req, parts.map((p) => runSearch(p)), parts.length);
            expect(merged.results.map((r) => r.score)).toHaveLength(report.results.length);
            merged.results.forEach((r, i) => expect(r.score).toBeCloseTo(report.results[i].score, 6));
          }
        });
      }
    });

  it('compared real builds in most of the random cases above', () => {
    expect(withBuilds).toBeGreaterThanOrEqual(18);
  });

  it('fills "+ any 2pc" with a real 2-piece set even when odd pieces have better stats', () => {
    const cc3 = piece('denial', 'cursed-corpse', 5);
    const cc6 = piece('imagination', 'cursed-corpse', 6);
    // Single pieces of 4-piece sets, made better than the Cursed Corpse pair in every stat.
    const better = (base: Fragment, setId: string): Fragment => ({ ...base, id: `${setId}-${base.slot}`, setId, substats: base.substats.map((s) => ({ ...s, value: s.value * 1.5 })), mainStat: { ...base.mainStat, value: base.mainStat.value * 1.5 } });
    const inventory = [piece('shock', 'executioners-tool', 1), piece('suppression', 'executioners-tool', 2), piece('ideal', 'black-wing', 3), piece('desire', 'black-wing', 4), cc3, cc6, better(cc3, 'sanguine-thorn'), better(cc6, 'prelude-to-a-hero')];
    const best = (setRequirement: SetRequirement) => {
      const cfg = defaultOptimizerConfig(gd, 'olga', gd.profileById['olga--game']);
      // The guide score: under kit damage Olga's Cursed Corpse pair is worth more than the odd pieces anyway.
      cfg.objective.basis = 'guide';
      cfg.objective.weights = { critRate: 1, critDmg: 1, atk: 1, hp: 0.5, def: 0.5, extraDmg: 0.5, dotDmg: 0.5 }; // a fixed stat order, so the test does not depend on the data's build
      cfg.pool = defaultPoolOptions();
      cfg.setRequirement = setRequirement;
      const req = buildSearchRequest(gd, 'olga', defaultCharacterState(gd, 'olga'), { critModel: 'default', setBonusStacking: 'default' }, cfg, buildCandidatePool(inventory, 'olga', cfg.pool), 'olga');
      const top = runSearch(req).results[0];
      return Object.fromEntries(top.sets.map((s) => [s.setId, s.count]));
    };
    const strictPair = { 'black-wing': 2, 'executioners-tool': 2, 'cursed-corpse': 2 };
    expect(best({ mode: 'options', options: [{ label: 'b', sets: [BW2, ET2], flexPairs: 1 }] })).toEqual(strictPair);
    expect(best({ mode: 'options', options: [{ label: 'b', sets: [BW2, ET2] }] })).toEqual(strictPair);
    // Only when broken pieces are explicitly allowed do the better odd pieces win.
    expect(best({ mode: 'options', options: [{ label: 'b', sets: [BW2, ET2] }], allowBroken: true })).toEqual(RAINBOW);
  });

  it('says which set cannot be completed', () => {
    const inventory = [piece('shock', 'sanguine-thorn', 1), piece('suppression', 'sanguine-thorn', 2), piece('denial', 'executioners-tool', 3), piece('ideal', 'executioners-tool', 4)];
    const lines = explainSetRequirement(gd, inventory, { mode: 'options', options: [{ label: 'a', sets: [ST4, ET2] }, { label: 'b', sets: [ET2, ET2] }] });
    expect(lines[0]).toBe('Option 1 (Sanguine Thorn 4pc + Executioner\'s Tool 2pc): Sanguine Thorn needs 4 different slots but you have eligible pieces in only 2 (I, II).');
    expect(lines[1]).toContain('Executioner\'s Tool needs 4 different slots');
  });
});

describe('Any sets with "No broken sets" (Owen 4/1/1 report, 2026-11-22)', () => {
  it('is only active when the flag is true; older settings stay unconstrained', async () => {
    const { bundledGameData } = await import('@/domain/gameData');
    const { effectiveSetRequirement, meetsSetRequirement } = await import('@/domain/optimizer/setRules');
    const gd = bundledGameData();
    expect(effectiveSetRequirement(gd, { mode: 'any' })).toEqual({ mode: 'any' });
    expect(effectiveSetRequirement(gd, { mode: 'any', noBroken: false })).toEqual({ mode: 'any', noBroken: false });
    const eff = effectiveSetRequirement(gd, { mode: 'any', noBroken: true });
    expect(eff.mode).toBe('options');
    const four = gd.sets.find((x) => x.pieces === 4)!;
    const twoA = gd.sets.filter((x) => x.pieces === 2)[0];
    const twoB = gd.sets.filter((x) => x.pieces === 2)[1];
    const twoC = gd.sets.filter((x) => x.pieces === 2)[2];
    const sizeOf = (id: string) => gd.setById[id]?.pieces;
    const stacking = 'stacks' as never;
    // 4+2 and 2+2+2 pass; 4+1+1 (Owen's build) and 3+3 do not
    expect(meetsSetRequirement(eff, { [four.id]: 4, [twoA.id]: 2 }, sizeOf, stacking)).toBe(true);
    expect(meetsSetRequirement(eff, { [twoA.id]: 2, [twoB.id]: 2, [twoC.id]: 2 }, sizeOf, stacking)).toBe(true);
    expect(meetsSetRequirement(eff, { [four.id]: 4, [twoA.id]: 1, [twoB.id]: 1 }, sizeOf, stacking)).toBe(false);
  });
});
