import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { checkConstraints } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, enabledConstraints, goalBasis, searchConstraints } from '@/domain/optimizer/prepare';
import { resultRows } from '@/domain/optimizer/resultRows';
import { runSearch } from '@/domain/optimizer/search';
import { resultColumns } from '@/ui/components/ResultsGrid';
import { SLOT_IDS, type CharacterState } from '@/domain/types';
import { accountBuildRanks, characterSetup } from '@/domain/calc/accountRanks';
import { goalBars } from '@/domain/calc/pageViews';
import { emptyAccount } from '@/persistence/schema';

// 5.0.141 P4: the stat view (Before combat / In combat) for the result columns and the player's own stat goals; guide goals stay Before combat.
const gd = bundledGameData();
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const CROWN = 'eq_ds05_005'; // +10% Crit Chance on Justice Attack cards: counts In combat only
const cid = 'rossweisse';
const state: CharacterState = { ...defaultCharacterState(gd, cid), manualRelics: [{ id: CROWN, star: 5 }], saveDataPick: 'manual' };

function setup() {
  const inventory = generateFragments(gd, { count: 160, seed: 41, levels: 'max' });
  const cfg = defaultOptimizerConfig(gd, cid, gd.profilesByCharacter[cid][0]);
  cfg.topN = 6;
  cfg.setRequirement = { mode: 'any' };
  cfg.constraints = [];
  const pool = buildCandidatePool(inventory, cid, cfg.pool);
  const report = runSearch(buildSearchRequest(gd, cid, state, settings, cfg, pool, 'view'));
  const prepared = prepareCharacter(gd, cid, state, settings, []);
  return { inventory, cfg, report, prepared };
}

describe('stat columns follow the view', () => {
  const { inventory, cfg, report, prepared } = setup();
  const ctx = { gd, characterId: cid, prepared, objective: cfg.objective, cfg, inventory, equipped: {}, currentScore: 100 };

  it('In combat is the default and shows the In combat stats; Before combat shows the screen stats (Crown counts only In combat)', () => {
    expect(report.results.length).toBeGreaterThan(2);
    const inCombat = resultRows(report, ctx);
    const before = resultRows(report, { ...ctx, layer: 'screen' });
    inCombat.forEach((row, i) => {
      const frags = SLOT_IDS.map((s) => inventory.find((f) => f.id === report.results[i].itemIds[s])).filter((f): f is NonNullable<typeof f> => !!f);
      const st = computeBuildStats(gd, prepared, frags);
      expect(row.stats.critRate).toBe(st.finals.critRate);
      expect(before[i].stats.critRate).toBe(st.screenFinals.critRate);
      // The Crown's +10 Crit Chance (and the partner's) are In combat only, so the two views really differ.
      expect(row.stats.critRate).toBeGreaterThan(before[i].stats.critRate + 9.99);
      // The score never depends on the view.
      expect(before[i].score).toBe(row.score);
    });
  });

  it('the column tooltip says which layer it shows', () => {
    const col = (layer: 'screen' | 'combat') => resultColumns('justice', false, '', false, layer).find((c) => c.key === 'stat-critRate')!.tooltip;
    expect(col('screen')).toMatch(/Before combat/);
    expect(col('combat')).toMatch(/In combat/);
  });
});

describe('stat goals follow the view', () => {
  const { inventory, cfg, report, prepared } = setup();
  const best = report.results[0];
  const frags = SLOT_IDS.map((s) => inventory.find((f) => f.id === best.itemIds[s])).filter((f): f is NonNullable<typeof f> => !!f);
  const st = computeBuildStats(gd, prepared, frags);
  // A goal exactly between the two layers on this build, so one layer passes it and the other fails it.
  const edge = Math.floor((st.finals.critRate + st.screenFinals.critRate) / 2);

  it('a user goal "Crit Chance >= edge" passes In combat and fails Before combat on the same build, whatever basis was saved', () => {
    for (const saved of [undefined, 'screen', 'combat'] as const) {
      const c = { ...cfg, constraints: [{ stat: 'critRate' as const, min: edge, enabled: true, ...(saved ? { basis: saved } : {}) }] };
      const inCombat = checkConstraints(st.finals, enabledConstraints(c, 'combat'), st.screenFinals);
      const before = checkConstraints(st.finals, enabledConstraints(c, 'screen'), st.screenFinals);
      expect(inCombat.ok, `saved basis ${saved}`).toBe(true);
      expect(before.ok, `saved basis ${saved}`).toBe(false);
      expect(searchConstraints(c, 'screen')[0].basis).toBe('screen');
      expect(searchConstraints(c, 'combat')[0].basis).toBe('combat');
    }
    // The saved data is kept (only ignored).
    expect(goalBasis({}, 'screen')).toBe('screen');
  });

  it('a guide (Potential 7) goal is checked Before combat in both views and always carries an explicit basis', () => {
    const goal = { stat: 'critRate' as const, min: edge, enabled: true, note: 'Potential 7 stat goal (for A).' };
    for (const saved of [undefined, 'combat'] as const) {
      const c = { ...cfg, constraints: [{ ...goal, ...(saved ? { basis: saved } : {}) }] };
      const a = enabledConstraints(c, 'combat');
      const b = enabledConstraints(c, 'screen');
      expect(a[0].basis).toBe('screen');
      expect(b[0].basis).toBe('screen');
      expect(checkConstraints(st.finals, a, st.screenFinals).ok).toBe(checkConstraints(st.finals, b, st.screenFinals).ok);
      expect(checkConstraints(st.finals, a, st.screenFinals).ok).toBe(false);
    }
  });
});

describe('the saved basis of a user goal is ignored; the view decides (review 5.0.141)', () => {
  it('whatever basis was saved, the goal reads the view; the saved value stays in the data', () => {
    for (const saved of [undefined, 'screen', 'combat'] as const) {
      const c = { ...defaultOptimizerConfig(gd, cid, gd.profilesByCharacter[cid][0]), constraints: [{ stat: 'critRate' as const, min: 50, enabled: true, ...(saved ? { basis: saved } : {}) }] };
      expect(enabledConstraints(c, 'combat')[0].basis, `saved ${saved}`).toBe('combat');
      expect(enabledConstraints(c, 'screen')[0].basis, `saved ${saved}`).toBe('screen');
      // Only read, never rewritten: the saved entry still holds what the player had.
      expect(c.constraints[0].basis).toBe(saved);
    }
  });
});

describe('the account views follow the stat view too (grade, Dashboard ranks, goal bars)', () => {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 160, seed: 41, levels: 'max' });
  for (const slot of SLOT_IDS) {
    const f = account.inventory.find((x) => x.slot === slot && !x.equippedBy);
    if (f) f.equippedBy = cid;
  }
  account.characters[cid] = { ...state, owned: true };
  const base = characterSetup(gd, account, cid);
  const worn = account.inventory.filter((f) => f.equippedBy === cid);
  const st = computeBuildStats(gd, base.p, worn);
  // A goal between the layers (the Crown's +10 Crit Chance counts In combat only): met In combat, missed Before combat.
  const edge = Math.floor((st.finals.critRate + st.screenFinals.critRate) / 2);
  account.optimizerConfigs[cid] = { ...base.cfg, constraints: [{ stat: 'critRate', min: edge, enabled: true }] } as never;

  it('accountBuildRanks (Dashboard, Characters, Optimizer picker) reads the goal In combat or Before combat', () => {
    const inCombat = accountBuildRanks(gd, account, 'combat').get(cid)!;
    const before = accountBuildRanks(gd, account, 'screen').get(cid)!;
    // (The guide's own goals may also be unmet; only the player's Crit Chance goal moves with the view.)
    const crit = (r: { unmetRequired: string[] }) => r.unmetRequired.filter((t) => /Crit Chance/.test(t) && t.includes(String(edge)));
    expect(crit(inCombat)).toEqual([]);
    expect(crit(before).length).toBe(1);
    // The default layer is In combat, as every older caller read it.
    expect(crit(accountBuildRanks(gd, account).get(cid)!)).toEqual([]);
  });

  it('goalBars (character list) reads the same layer', () => {
    const own = (layer: 'combat' | 'screen') => goalBars(gd, account, cid, layer).find((g) => g.stat === 'critRate' && g.goal === edge)!;
    const a = own('combat');
    const b = own('screen');
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(false);
    expect(a.value).toBeCloseTo(Math.round(st.finals.critRate * 10) / 10, 5);
    expect(b.value).toBeCloseTo(Math.round(st.screenFinals.critRate * 10) / 10, 5);
  });
});
