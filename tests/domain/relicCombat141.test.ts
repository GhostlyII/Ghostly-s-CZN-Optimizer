import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { cappedCritChance, checkConstraints, conditionalFromSets, defaultObjectiveConfig, makeEvaluator, NO_CONDITIONAL, partnerCombat, type ObjectiveConfig } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, finalStatsFromVec, prepareCharacter, screenFinalsFromVec, withoutRelicSlot } from '@/domain/calc/stats';
import { emptyVec } from '@/domain/calc/vectors';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS } from '@/domain/types';
import { checkedValue, relicPctWorthOf } from '@/domain/calc/kit';
import { epiphaniesOf, kitOf } from '@/domain/relics/kit';
import { damagingFocusCards } from '@/domain/relics/saveDataFocus';
import { fullyBuffed } from '@/domain/calc/fullyBuffed';
import { relicCombatLines, relicLineKey, relicLineState } from '@/domain/relics/relicCombat';
import { kitMakesStackCard } from '@/domain/relics/relicCombat';
import { relicData } from '@/domain/relics/relics';
import { MET_CONDITIONS } from '@/domain/relics/relicConditions';
import type { CharacterState } from '@/domain/types';

// 5.0.141 P1: relics count in combat (relicCombat.ts is the one resolver; stats.ts adds the lines to the In combat layer only).
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const CROWN = 'eq_ds05_005';
const OPE = 'eq_ds05_007';
const stateWith = (cid: string, ...ids: string[]): CharacterState => ({ ...defaultCharacterState(gd, cid), manualRelics: ids.map((id) => ({ id, star: 5 })), saveDataPick: 'manual' });
const objectiveOf = (cid: string, extra: Partial<ObjectiveConfig> = {}): ObjectiveConfig => ({ ...defaultObjectiveConfig(gd, gd.profileById[`${cid}--${cid}`] ?? gd.profilesByCharacter[cid]?.[0] ?? null, gd.characterById[cid].attribute), ...extra });
const prep = (cid: string, ids: string[], cfg?: Parameters<typeof prepareCharacter>[5]) => prepareCharacter(gd, cid, ids.length ? stateWith(cid, ...ids) : defaultCharacterState(gd, cid), settings, undefined, cfg);

describe('Crown of Corruption for Rossweisse: a card-limited line counts In combat, never Before combat', () => {
  const p = prep('rossweisse', [CROWN]);
  const without = prep('rossweisse', []);
  const empty = computeBuildStats(gd, p, []);
  const emptyWithout = computeBuildStats(gd, without, []);

  it('is a "cards" line that reaches every focus card (Flicker Blade qualifies)', () => {
    const s = relicLineState('rossweisse', relic(CROWN), 0)!;
    expect(s).toMatchObject({ kind: 'cards', stat: 'critRate', share: 1, counted: true, amount: 10 });
    expect(s.qualifyText).toMatch(/Flicker Blade/);
    expect(p.relicLines?.map((l) => l.relicId)).toEqual([CROWN]);
  });

  it('adds +10 Crit Chance to In combat, and nothing Before combat', () => {
    expect(empty.finals.critRate - emptyWithout.finals.critRate).toBeCloseTo(10, 9);
    expect(empty.screenFinals.critRate).toBeCloseTo(emptyWithout.screenFinals.critRate, 9);
    expect(empty.screen.critRate).toBeCloseTo(emptyWithout.screen.critRate, 9);
    // The Before combat layer is exactly the screen layer plus the relics' Before-combat stats: stripping the combat vector changes nothing there.
    expect(screenFinalsFromVec({ ...p, relicCombatVec: undefined }, emptyVec()).critRate).toBe(screenFinalsFromVec(p, emptyVec()).critRate);
  });

  it('keeps the crit cap at 100 in the score', () => {
    const cfg = objectiveOf('rossweisse', { kind: 'damage' });
    const f = finalStatsFromVec(p, emptyVec());
    const hot = { ...f, critRate: 100 };
    const hotter = { ...f, critRate: 110 };
    const pc = partnerCombat(p, cfg);
    expect(cappedCritChance(110, NO_CONDITIONAL, pc)).toBe(1);
    const expected = makeEvaluator(gd.formulas, p, { ...cfg, kind: 'weighted', basis: 'kit' });
    expect(expected.score(hotter, NO_CONDITIONAL)).toBeCloseTo(expected.score(hot, NO_CONDITIONAL), 9);
  });

  it('raises the damage score when Crit Chance is below the cap, and a character with no relics scores as before', () => {
    const cfg = { ...objectiveOf('rossweisse'), kind: 'weighted' as const, basis: 'kit' as const };
    const withScore = makeEvaluator(gd.formulas, p, cfg).score(empty.finals, conditionalFromSets(empty.sets.active, cfg));
    const woScore = makeEvaluator(gd.formulas, without, cfg).score(emptyWithout.finals, conditionalFromSets(emptyWithout.sets.active, cfg));
    expect(empty.finals.critRate).toBeLessThan(90);
    expect(withScore).toBeGreaterThan(woScore);
    expect(without.relicLines).toBeUndefined();
    expect(without.relicCombatVec).toBeUndefined();
    expect(partnerCombat(without, cfg).ampAll).toBe(1);
  });

  it('a Potential 7 style goal on the Before combat layer gives the same result with and without the line', () => {
    const goal = [{ stat: 'critRate' as const, basis: 'screen' as const, min: 30 }];
    const a = checkConstraints(empty.finals, goal, empty.screenFinals);
    const b = checkConstraints(emptyWithout.finals, goal, emptyWithout.screenFinals);
    expect(a.details[0].value).toBeCloseTo(b.details[0].value, 9);
    expect(a.ok).toBe(b.ok);
    // The same goal read In combat does see the +10.
    const inCombat = checkConstraints(empty.finals, [{ stat: 'critRate', min: 30 }], empty.screenFinals);
    expect(inCombat.details[0].value).toBeCloseTo(a.details[0].value + 10, 9);
  });

  it('leaves the slot out for the Relics compare: the compared slot never counts twice', () => {
    const noSlot = withoutRelicSlot(p, stateWith('rossweisse', CROWN), relic(CROWN).slot);
    expect(noSlot.relicCombatVec).toBeUndefined();
    expect(noSlot.relicLines).toBeUndefined();
    expect(finalStatsFromVec(noSlot, emptyVec()).critRate).toBeCloseTo(finalStatsFromVec(without, emptyVec()).critRate, 9);
    // Another slot's relic stays.
    const other = withoutRelicSlot(p, stateWith('rossweisse', CROWN), relic(CROWN).slot === 'weapon' ? 'armor' : 'weapon');
    expect(other.relicLines).toHaveLength(1);
  });
});

describe('Overloaded Power Engine: a stacking line with a default from the kit', () => {
  it("Rossweisse's kit makes a Bind card (Sword Tassel), so it starts at the maximum: +3% x 10 = +30% Crit DMG", () => {
    expect(kitMakesStackCard('rossweisse', relic(OPE).stackTalents)?.card.name).toBe('Sword Tassel');
    const s = relicLineState('rossweisse', relic(OPE), 0)!;
    expect(s).toMatchObject({ kind: 'stacks', maxStacks: 10, stacks: 10, defaultStacks: 10, stat: 'critDmg', amount: 30, counted: true });
    const withLine = computeBuildStats(gd, prep('rossweisse', [OPE]), []).finals.critDmg;
    const without = computeBuildStats(gd, prep('rossweisse', []), []).finals.critDmg;
    expect(withLine - without).toBeCloseTo(30, 9);
  });

  it('a kit that makes no Bind card starts at 0 and counts nothing', () => {
    const who = gd.characters.map((c) => c.id).find((id) => !kitMakesStackCard(id, relic(OPE).stackTalents))!;
    const s = relicLineState(who, relic(OPE), 0)!;
    expect(s).toMatchObject({ stacks: 0, defaultStacks: 0, counted: false, amount: 0 });
    expect(s.stackNote).toMatch(/makes no Bind card/);
  });

  it('the saved counter wins, is clamped to 0..max, and Fully buffed shows the maximum without changing it', () => {
    const key = relicLineKey(OPE, 0);
    expect(relicLineState('rossweisse', relic(OPE), 0, { relicLines: { [key]: { stacks: 4 } } })).toMatchObject({ stacks: 4, amount: 12 });
    expect(relicLineState('rossweisse', relic(OPE), 0, { relicLines: { [key]: { stacks: 99 } } })!.stacks).toBe(10);
    expect(relicLineState('rossweisse', relic(OPE), 0, { relicLines: { [key]: { stacks: -3 } } })).toMatchObject({ stacks: 0, counted: false });
    const who = gd.characters.map((c) => c.id).find((id) => !kitMakesStackCard(id, relic(OPE).stackTalents))!;
    const full = relicLineState(who, relic(OPE), 0, { relicLines: { [key]: { stacks: 2 } }, fullyBuffed: true })!;
    expect(full).toMatchObject({ stacks: 10, amount: 30 });
    expect(relicLineState(who, relic(OPE), 0, { relicLines: { [key]: { stacks: 2 } } })!.stacks).toBe(2);
  });
});

describe('condition lines are off until ticked', () => {
  // A line the game gates behind a condition that is not in the always-met list, for a kit that can reach it.
  const found = (() => {
    for (const item of relicData.items) {
      for (let i = 0; i < (item.effects?.length ?? 0); i++) {
        const e = item.effects![i];
        if (!['critRate', 'critDmg'].includes(e.kind) || !e.condition || MET_CONDITIONS.has(e.condition) || e.maxStacks || e.cards) continue;
        const s = relicLineState('rossweisse', item, i);
        if (s && s.kind === 'condition' && !s.never) return { item, i, key: relicLineKey(item.id, i), stat: e.kind as 'critRate' | 'critDmg', value: e.value };
      }
    }
    return null;
  })();

  it('is off by default, counts when ticked, and counts under Fully buffed without touching the saved tick', () => {
    expect(found).not.toBeNull();
    const { item, i, key, value } = found!;
    expect(relicLineState('rossweisse', item, i)).toMatchObject({ kind: 'condition', on: false, counted: false, amount: 0, defaultOn: false });
    expect(relicLineState('rossweisse', item, i, { relicLines: { [key]: { on: true } } })).toMatchObject({ on: true, counted: true, amount: value });
    const full = relicLineState('rossweisse', item, i, { fullyBuffed: true })!;
    expect(full).toMatchObject({ on: true, counted: true, amount: value });
    // The scores follow: ticked > unticked.
    const base = computeBuildStats(gd, prep('rossweisse', [item.id]), []).finals;
    const ticked = computeBuildStats(gd, prep('rossweisse', [item.id], { relicLines: { [key]: { on: true } } }), []).finals;
    expect(ticked[found!.stat] - base[found!.stat]).toBeCloseTo(value, 9);
  });

  it('the Fully buffed column adds the lines that are not counted yet, and nothing for lines that already count', () => {
    const { item, i, stat, value } = found!;
    const p = prep('rossweisse', [item.id, CROWN]);
    const fb = fullyBuffed(computeBuildStats(gd, p, []).finals, computeBuildStats(gd, p, []).sets, [], { set: (x) => x, stat: (x) => x }, 'justice', p.relicLines);
    const base = computeBuildStats(gd, p, []).finals;
    expect(fb).not.toBeNull();
    expect(fb!.ledger.some((l) => l.kind === 'relic' && l.stat === stat && Math.abs(l.value - value) < 1e-9)).toBe(true);
    expect(fb!.finals[stat] - base[stat]).toBeGreaterThanOrEqual(value - 1e-9);
    // Crown already counts In combat: it adds nothing more.
    expect(fb!.ledger.filter((l) => l.from === 'Crown of Corruption')).toHaveLength(0);
    expect(relicLineState('rossweisse', item, i)!.fullAmount).toBe(value);
  });
});

describe('Damage Amount and the sweep', () => {
  it('a Damage Amount line multiplies the damage score by 1 + x% (the Damage goal, same stats)', () => {
    const who = 'rossweisse';
    const found = relicData.items.find((it) => (it.effects ?? []).some((e, i) => e.kind === 'damageAmount' && !e.cards && relicLineState(who, it, i)?.kind === 'cards' && relicLineState(who, it, i)!.counted))!;
    const idx = found.effects!.findIndex((e, i) => e.kind === 'damageAmount' && !e.cards && relicLineState(who, found, i)?.counted);
    const x = relicLineState(who, found, idx)!.amount;
    const p = prep(who, [found.id]);
    const only = { ...p, relicCombatVec: undefined, relicDamageAmount: undefined };
    const cfg = { ...objectiveOf(who), kind: 'damage' as const };
    const f = computeBuildStats(gd, p, []).finals;
    const a = makeEvaluator(gd.formulas, p, cfg).score(f, NO_CONDITIONAL);
    const b = makeEvaluator(gd.formulas, only, cfg).score(f, NO_CONDITIONAL);
    expect(x).toBeGreaterThan(0);
    expect(p.relicDamageAmount).toBeCloseTo(x, 9);
    expect(a / b).toBeCloseTo(1 + x / 100, 9);
  });

  it('no relics chosen: no lines, nothing counted, for every character', () => {
    for (const c of gd.characters) {
      const p = prepareCharacter(gd, c.id, defaultCharacterState(gd, c.id), settings);
      expect(p.relicLines, c.id).toBeUndefined();
      expect(p.relicCombatVec, c.id).toBeUndefined();
      expect(p.relicDamageAmount, c.id).toBeUndefined();
    }
  });

  it('every line the resolver lists for every chosen relic is consistent: counted lines have an amount, others none', () => {
    const lines = gd.characters.flatMap((c) => relicCombatLines(c.id, relicData.items.slice(0, 400).map((i) => ({ id: i.id, star: 5 }))));
    expect(lines.length).toBeGreaterThan(50);
    for (const l of lines) {
      if (l.counted) expect(l.amount, l.key).not.toBe(0);
      else expect(l.amount, l.key).toBe(0);
      expect(l.stacks).toBeGreaterThanOrEqual(0);
      if (l.maxStacks) expect(l.stacks).toBeLessThanOrEqual(l.maxStacks);
    }
  });
});

describe('Potential 7 thresholds ignore the relics in-combat lines (review fix 1)', () => {
  // Guide (Potential 7) goals are always checked Before combat: a relic's in-combat line must not move the checked value.
  const cases = [
    { cid: 'rossweisse', stat: 'atkPct' as const, check: 'atk' as const },
    { cid: 'luke', stat: 'critRate' as const, check: 'critRate' as const },
  ];
  for (const { cid, stat, check } of cases) {
    it(`${cid}: the ${check} threshold reads the same with and without a counted relic line, and with Fully buffed`, () => {
      // A relic whose line for this stat counts In combat for this character under the given setting (found by the resolver, not hard-coded).
      const pickFor = (cfg?: { fullyBuffed: boolean }) => {
        for (const it of relicData.items) {
          const hit = (it.effects ?? []).some((_, i) => {
            const s = relicLineState(cid, it, i, cfg);
            return !!s && s.stat === stat && s.counted && s.amount > 0;
          });
          if (hit) return it.id;
        }
        return null;
      };
      // Fully buffed always has such a relic; the default (nothing ticked) may have none for a stat, and then only Fully buffed is checked.
      expect(pickFor({ fullyBuffed: true }), `a ${stat} relic line for ${cid}`).not.toBeNull();
      for (const cfg of [undefined, { fullyBuffed: true }]) {
        const pick = pickFor(cfg);
        if (!pick) continue;
        const p = prep(cid, [pick], cfg);
        expect(p.relicCombatVec, 'the line counts In combat').toBeDefined();
        const stripped = { ...p, relicCombatVec: undefined };
        const f = computeBuildStats(gd, p, []).finals;
        const f0 = computeBuildStats(gd, stripped, []).finals;
        const key = stat === 'atkPct' ? 'atk' : 'critRate';
        expect(f[key], 'the In combat value does see the line').toBeGreaterThan(f0[key]);
        expect(checkedValue(p, f, check)).toBeCloseTo(checkedValue(stripped, f0, check), 6);
      }
    });
  }
});

describe('Fully buffed adds the relic Attack / Defense / Max HP lines too (review fix 8)', () => {
  it('an Attack line that does not count yet adds exactly its percent x the build\'s worth of 1% to the Fully buffed Attack', () => {
    // 2026-12-10 (changed pin): The Final Command's trigger (AP gained by the wearer's own cards) is now kit-checked, so Rossweisse's kit, which has no AP card, never reaches it;
    // Blazebell (Justice, like Rossweisse, with an AP card) does, and it is still the one Attack line that is off by default.
    const cid = 'blazebell';
    let found: { id: string; value: number } | null = null;
    for (const it of relicData.items) {
      for (let i = 0; i < (it.effects?.length ?? 0); i++) {
        const s = relicLineState(cid, it, i);
        if (s && s.stat === 'atkPct' && !s.never && !s.counted && s.fullAmount > 0) found = found ?? { id: it.id, value: s.fullAmount };
      }
    }
    expect(found, 'an Attack line off by default').not.toBeNull();
    const p = prep(cid, [found!.id]);
    const stats = computeBuildStats(gd, p, []);
    const fb = fullyBuffed(stats.finals, stats.sets, [], { set: (x) => x, stat: (x) => x }, 'justice', p.relicLines, relicPctWorthOf(p));
    expect(fb).not.toBeNull();
    // Expected value written out from the formula (inner bracket x percent x outer multiplier), not read back from the function under test.
    const inner = p.partnerFlatScaled ? p.base.atk + p.partner.atk : p.base.atk;
    const expected = ((inner * found!.value) / 100) * (1 + (p.partner.atkPct + p.extra.atkPct) / 100);
    expect(fb!.finals.atk - stats.finals.atk).toBeCloseTo(expected, 6);
    expect(expected).toBeGreaterThan(0);
  });

  it('a Damage Amount line is listed at its full amount, never as an empty "+0%" row', () => {
    const who = 'rossweisse';
    const p = prep(who, [relicData.items.find((it) => (it.effects ?? []).some((e, i) => e.kind === 'damageAmount' && !e.cards && relicLineState(who, it, i)?.counted))!.id]);
    const stats = computeBuildStats(gd, p, []);
    const fb = fullyBuffed(stats.finals, stats.sets, [], { set: (x) => x, stat: (x) => x }, 'justice', p.relicLines, relicPctWorthOf(p));
    const rows = (fb?.sources ?? []).filter((s) => /damage/.test(s.text));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.text).not.toMatch(/\+0(\.0)?% damage/);
  });
});

describe('card limits use the epiphany the player chose (review fix 9)', () => {
  it('the share of a card-limited line follows the saved epiphany, through prepareCharacter too', () => {
    let hit: { cid: string; id: string; idx: number; card: string; n: number; plain: number; chosen: number } | null = null;
    outer: for (const c of gd.characters) {
      for (const f of damagingFocusCards(c.id)) {
        for (const ep of epiphaniesOf(kitOf(c.id), f.id)) {
          for (const it of relicData.items) {
            for (let i = 0; i < (it.effects?.length ?? 0); i++) {
              if (!it.effects![i].cards) continue;
              const a = relicLineState(c.id, it, i);
              const b = relicLineState(c.id, it, i, { epiphanies: { [f.id]: ep.epiphany! } });
              if (a && b && Math.abs(a.share - b.share) > 1e-9) { hit = { cid: c.id, id: it.id, idx: i, card: f.id, n: ep.epiphany!, plain: a.share, chosen: b.share }; break outer; }
            }
          }
        }
      }
    }
    expect(hit, 'a card limit that an epiphany changes').not.toBeNull();
    const { cid, id, idx, card, n, plain, chosen } = hit!;
    expect(plain).not.toBeCloseTo(chosen, 9);
    const st = { ...stateWith(cid, id), epiphanies: { [card]: n } };
    const p = prepareCharacter(gd, cid, st, settings);
    const line = p.relicLines?.find((l) => l.relicId === id && l.effectIndex === idx);
    // The line is present when the chosen version still reaches some card, else it is listed as never counted; either way the share is the chosen one.
    expect(line?.share).toBeCloseTo(chosen, 9);
  });
});

describe('characters without chosen relics score exactly as before 5.0.141', () => {
  // Expected values were computed by running this same sweep on the committed code (git HEAD, before the relic work), not by this code:
  // per character [score, atk, critRate, critDmg, screen atk] of the empty build, then of the same fixed 5 fragments (generateFragments seed 7).
  const BEFORE: Record<string, number[]> = {
    rossweisse: [176.20657200000002, 467, 13, 137, 467, 221.72104807660796, 485.934, 22, 142.1, 486],
    luke: [185.262156, 491, 13, 137, 491, 200.5979518224, 509.982, 22, 142.1, 510],
    amir: [176.85485999999997, 382, 13, 125, 382, 213.47109633024, 400.764, 22, 130.1, 401],
    anika: [152.81297999999998, 405, 13, 137, 405, 166.70278159199998, 423.81, 22, 142.1, 424],
    renoa: [193.59895302, 491, 13, 137, 491, 246.5900472264808, 509.982, 22, 142.1, 510],
    rin: [176.20657200000002, 467, 13, 137, 467, 191.1388345488, 485.934, 22, 142.1, 486],
    nine: [187.11100439999998, 407, 13, 137, 407, 226.74315965183996, 425.814, 22, 142.1, 426],
    hugo: [190.54458, 505, 13, 137, 505, 242.289087907716, 524.01, 22, 142.1, 524],
    khalipe: [188.22887999999998, 407, 13, 125, 407, 225.35533372103998, 425.814, 22, 130.1, 426],
    veronica: [194.31774000000001, 515, 13, 137, 515, 251.01819756971997, 534.03, 22, 142.1, 534],
  };
  const inv = generateFragments(gd, { count: 120, seed: 7, levels: 'max' });
  const frags = SLOT_IDS.map((s) => inv.find((f) => f.slot === s)!).filter(Boolean);

  for (const [cid, expected] of Object.entries(BEFORE)) {
    it(`${cid}: the same score and stats as the committed code, empty and with five fragments`, () => {
      const cfg = defaultObjectiveConfig(gd, gd.profilesByCharacter[cid]?.[0] ?? null, gd.characterById[cid].attribute);
      const p = prepareCharacter(gd, cid, defaultCharacterState(gd, cid), settings, undefined);
      const got: number[] = [];
      for (const fr of [[], frags]) {
        const st = computeBuildStats(gd, p, fr);
        got.push(makeEvaluator(gd.formulas, p, cfg).score(st.finals, conditionalFromSets(st.sets.active, cfg)), st.finals.atk, st.finals.critRate, st.finals.critDmg, st.screenFinals.atk);
      }
      expect(got).toHaveLength(expected.length);
      got.forEach((v, i) => expect(v, `${cid}[${i}]`).toBeCloseTo(expected[i], 9));
    });
  }
});

describe('the optimizer worker does not bundle the relic resolver', () => {
  // stats.ts (evaluated in the worker) reaches the resolver through a hook; a runtime import of relicCombat there would pull the kit data into every worker.
  const runtimeImportOfResolver = /^import\s+(?!type\b)[^;]*from\s+'[^']*relics\/relicCombat'/m;
  it.each(['src/domain/calc/stats.ts', 'src/domain/calc/fullyBuffed.ts', 'src/domain/calc/objectives.ts', 'src/domain/optimizer/search.ts'])('%s has no runtime import of relicCombat', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(runtimeImportOfResolver);
  });
  it('the resolver installs itself when it loads, so preparing a character with relics works for every caller that imports it', () => {
    expect(prep('rossweisse', [CROWN]).relicLines).toHaveLength(1);
  });
});
