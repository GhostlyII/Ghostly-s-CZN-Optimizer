import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { buildDifference, equipClickLine, inOutText, pieceText } from '@/domain/loadouts/buildDifference';
import { buildAsText } from '@/domain/loadouts/buildText';
import { planCopySettings, settingsSummary } from '@/domain/optimizer/copySettings';
import { defaultOptimizerConfig, PRESET_VERSION } from '@/domain/optimizer/prepare';
import { recommendationConfig } from '@/domain/calc/accountRanks';
import { emptyAccount } from '@/persistence/schema';
import { searchRunLine, searchTimeLeftMs, searchTimeLeftText } from '@/domain/optimizer/runSummary';
import { diagnosticGoals, startGoalDiagnostic, type DiagnosticSearch } from '@/domain/optimizer/goalDiagnostic';
import { SLOT_IDS, type Fragment, type SlotId } from '@/domain/types';
import type { BuildResult, SearchReport } from '@/domain/optimizer/types';

const gd = bundledGameData();
const frags = generateFragments(gd, { count: 80, seed: 5, levels: 'max' }).map((f, i) => ({ ...f, id: `piece-${i}`, gameUid: `UID-SECRET-${i}`, notes: 'private note', tags: ['mytag'] }));
const bySlot = (n: number) => Object.fromEntries(SLOT_IDS.map((s) => [s, frags.filter((f) => f.slot === s)[n]])) as Record<SlotId, Fragment>;

describe('build difference (Q30)', () => {
  it('lists pieces in and out per slot and skips unchanged ones', () => {
    const a = bySlot(0);
    const b = { ...bySlot(1), ideal: a.ideal, shock: undefined as unknown as Fragment };
    const d = buildDifference(a, b);
    expect(d.same).toBe(false);
    expect(d.swaps.map((s) => s.slot)).not.toContain('ideal');
    const shock = d.swaps.find((s) => s.slot === 'shock')!;
    expect(shock.in).toBeNull();
    expect(shock.out?.id).toBe(a.shock.id);
    expect(buildDifference(a, a).same).toBe(true);
    expect(inOutText(gd, buildDifference(a, a)).line).toMatch(/No change/);
  });

  it('writes an In/Out line with piece names and no ids', () => {
    const d = buildDifference(bySlot(0), bySlot(1));
    const t = inOutText(gd, d);
    expect(t.line.startsWith('In: ')).toBe(true);
    expect(t.line).toContain('Out: ');
    expect(t.line).not.toMatch(/piece-\d|UID/);
    expect(t.in).toContain(pieceText(gd, bySlot(1).ideal));
  });

  it('empty current slot gives In only for that slot', () => {
    const d = buildDifference({}, { ideal: bySlot(0).ideal });
    expect(d.swaps).toHaveLength(1);
    expect(inOutText(gd, d).out).toBe('nothing');
  });

  it('click line names the build sets and never says Assault', () => {
    const p = bySlot(1);
    const line = equipClickLine(gd, p, buildDifference(bySlot(0), p));
    expect(line).toContain('Equip in game will click');
    expect(line).toContain('never clicks Remove, Dismantle, Craft or Upgrade');
    expect(line).not.toMatch(/assault/i);
    expect(equipClickLine(gd, p, buildDifference(p, p))).toMatch(/nothing to change/);
  });
});

describe('Copy as text (Q32)', () => {
  it('has pieces, stats and In/Out, but no id, uid, note, tag or wearer', () => {
    const cur = bySlot(0);
    const p = bySlot(1);
    const text = buildAsText(gd, { characterName: 'Haru', rank: 2, scoreText: '123.4', unit: 'kit damage', deltaText: '+8.2 (+6.6%)', same: false, sets: [{ name: 'Black Wing', count: 4 }], pieces: p, difference: buildDifference(cur, p), stats: [{ label: 'ATK', value: '1,234' }], goals: { met: 2, total: 3 } });
    expect(text.startsWith('**Haru - build #2**')).toBe(true);
    expect(text).toContain('Black Wing 4pc');
    expect(text).toContain('Stat goals met: 2/3');
    expect(text).toContain('In: ');
    expect(text.split('\n').filter((l) => l.startsWith('- ')).length).toBe(6);
    expect(text).not.toMatch(/piece-\d|UID|private note|mytag/);
    expect(text).not.toMatch(/assault/i);
  });
  it('says already worn and skips the In/Out line when nothing changes', () => {
    const p = bySlot(0);
    const text = buildAsText(gd, { characterName: 'Haru', rank: 1, scoreText: '1', unit: 'x', deltaText: null, same: true, sets: [], pieces: p, difference: buildDifference(p, p), stats: [], goals: null });
    expect(text).toContain('(already worn)');
    expect(text).not.toContain('In: ');
  });
});

describe('Copy settings (Q22, refuse with a list)', () => {
  const chars = gd.characters;
  const src = chars[0];
  const sameAttr = chars.find((c) => c.id !== src.id && c.attribute === src.attribute)!;
  const otherAttr = chars.find((c) => c.attribute !== src.attribute)!;
  const base = () => ({ ...defaultOptimizerConfig(gd, src.id, null), constraints: [], setRequirement: { mode: 'any' as const } });

  it('copies everything to a same-attribute character as custom settings', () => {
    const cfg = { ...base(), constraints: [{ stat: 'critRate' as const, min: 60, enabled: true }], setRequirement: { mode: 'options' as const, options: [{ label: 'x', sets: [{ setId: gd.sets[0].id, pieces: gd.sets[0].pieces }] }], allowBroken: false } };
    const plan = planCopySettings(gd, cfg, src.id, sameAttr.id);
    expect(plan.blockers).toEqual([]);
    expect(plan.config!.constraints).toEqual(cfg.constraints);
    expect(plan.config!.setRequirement).toEqual(cfg.setRequirement);
    expect(plan.config!.profileId).toBeNull();
    expect(plan.notes.join(' ')).toContain('custom settings');
    expect(plan.config!.presetVersion).toBe(PRESET_VERSION);
    expect(plan.config!.setRequirement).not.toBe(cfg.setRequirement);
  });

  it('saves the copy under the target build type so the loader does not swap the preset defaults back in', () => {
    const tgt = chars.find((c) => c.id !== src.id && (gd.profilesByCharacter[c.id] ?? []).length > 0 && c.attribute === src.attribute)!;
    const profile = gd.profilesByCharacter[tgt.id][0];
    const cfg = { ...base(), constraints: [{ stat: 'critRate' as const, min: 61, enabled: true }], setRequirement: { mode: 'options' as const, options: [{ label: 'x', sets: [{ setId: gd.sets[1].id, pieces: gd.sets[1].pieces }] }], allowBroken: true } };
    const plan = planCopySettings(gd, cfg, src.id, tgt.id, profile.id);
    expect(plan.config!.profileId).toBe(profile.id);
    expect(plan.notes.join(' ')).toContain('stays on its current build type');
    for (const manual of [false, true]) {
      const loaded = recommendationConfig(gd, tgt.id, profile, emptyAccount().settings, plan.config!, manual, gd.profilesByCharacter[tgt.id]);
      expect(loaded.setRequirement).toEqual(cfg.setRequirement);
      expect(loaded.constraints.find((c) => c.stat === 'critRate' && c.min === 61)).toBeTruthy();
    }
  });

  it('refuses a goal on another attribute and lists it, applying nothing', () => {
    const foreign = (['passion', 'order', 'justice', 'void', 'instinct'] as const).find((a) => a !== otherAttr.attribute)!;
    const cfg = { ...base(), constraints: [{ stat: `${foreign}Dmg` as never, min: 40, enabled: true }, { stat: 'critRate' as const, min: 60, enabled: true }] };
    const plan = planCopySettings(gd, cfg, src.id, otherAttr.id);
    expect(plan.config).toBeNull();
    expect(plan.blockers).toHaveLength(1);
    expect(plan.blockers[0]).toContain('another attribute');
    // The same settings are fine for a character of that attribute.
    const owner = chars.find((c) => c.attribute === foreign && c.id !== src.id);
    if (owner) expect(planCopySettings(gd, cfg, src.id, owner.id).blockers).toEqual([]);
  });

  it('refuses an unknown required set and a pinned piece', () => {
    const cfg = { ...base(), setRequirement: { mode: 'options' as const, options: [{ label: 'gone', sets: [{ setId: 'no-such-set', pieces: 4 }] }] } };
    expect(planCopySettings(gd, cfg, src.id, sameAttr.id).blockers[0]).toContain('no-such-set');
    const pinned = { ...base(), pool: { ...base().pool, slotLocks: { ideal: 'x1' } } };
    const plan = planCopySettings(gd, pinned, src.id, sameAttr.id);
    expect(plan.config).toBeNull();
    expect(plan.blockers[0]).toContain('pinned');
  });

  it('refuses a main stat of another attribute', () => {
    const slots = ['ideal', 'desire', 'imagination'] as const;
    const el = gd.stats.find((s) => s.attribute && s.attribute !== otherAttr.attribute && slots.some((sl) => gd.slotById[sl].mainStats.includes(s.id)));
    expect(el).toBeTruthy();
    const slot = slots.find((s) => gd.slotById[s].mainStats.includes(el!.id))!;
    const cfg = { ...base(), pool: { ...base().pool, mainStats: { [slot]: [el!.id] } } };
    expect(planCopySettings(gd, cfg, src.id, otherAttr.id).config).toBeNull();
  });

  it('moves the own-attribute weight to the target attribute and says so; same character is refused', () => {
    const w = `${src.attribute}Dmg` as 'voidDmg';
    const cfg = { ...base(), objective: { ...base().objective, weights: { ...base().objective.weights, [w]: 0.8 } } };
    const plan = planCopySettings(gd, cfg, src.id, otherAttr.id);
    expect(plan.config!.objective.weights[w]).toBeUndefined();
    expect(plan.config!.objective.weights[`${otherAttr.attribute}Dmg` as 'voidDmg']).toBe(0.8);
    expect(plan.notes.join(' ')).toContain('weight');
    expect(planCopySettings(gd, cfg, src.id, src.id).config).toBeNull();
  });

  it('does not change the source settings', () => {
    const cfg = base();
    const copy = JSON.stringify(cfg);
    planCopySettings(gd, cfg, src.id, sameAttr.id);
    expect(JSON.stringify(cfg)).toBe(copy);
  });

  it('summary names the old settings and whether they were saved', () => {
    expect(settingsSummary(gd, base(), 'Main', true)).toMatch(/^Main, .*any sets, 0 stat goals on/);
    expect(settingsSummary(gd, base(), null, false)).toMatch(/^the recommended defaults \(nothing saved yet\): custom settings/);
  });
});

describe('single-run lines (Q38)', () => {
  it('says the search clicks nothing and gives the numbers', () => {
    const t = searchRunLine({ characterName: 'Haru', combinations: 1234567, eligible: 42, timeLimitSec: 30, topN: 10 });
    expect(t).toContain('clicks nothing in the game');
    expect(t).toContain('Haru');
    expect(t).toContain('42 saved fragments');
    expect(t).not.toMatch(/assault/i);
  });
  it('time left: nothing early, bounded by the time limit, shrinks with progress', () => {
    expect(searchTimeLeftMs(1000, 0.5, 30000)).toBeNull();
    expect(searchTimeLeftMs(5000, 0.01, 30000)).toBe(25000);
    expect(searchTimeLeftMs(10000, 0.5, 60000)).toBe(10000);
    expect(searchTimeLeftMs(29000, 0.1, 30000)).toBe(1000);
    expect(searchTimeLeftText(29500, 0.1, 30000)).toBe('a few seconds left (estimate)');
    expect(searchTimeLeftText(10000, 0.5, 60000)).toBe('about 10 s left (estimate)');
    expect(searchTimeLeftText(60000, 0.1, 600000)).toBe('about 9 min left (estimate)');
    expect(searchTimeLeftText(1000, 0.5, 30000)).toBe('');
  });
});

describe('goal diagnostic (Q31)', () => {
  const cfg = {
    ...defaultOptimizerConfig(gd, 'haru', null),
    timeLimitSec: 30,
    constraints: [
      { stat: 'critRate' as const, min: 60, enabled: true },
      { stat: 'critDmg' as const, min: 120, enabled: false },
      { stat: 'atk' as const, min: 1000, enabled: true },
    ],
  };
  const result = (score: number): BuildResult => ({ itemIds: {}, score, finals: {} as never, sets: [], constraints: { ok: true, shortfall: 0, details: [] }, conditional: {} as never });
  const report = (status: SearchReport['status'], score: number | null, proven = true): SearchReport => ({ requestId: 'r', status, proven, results: score === null ? [] : [result(score)], nodes: 0, leaves: 0, prunedByBound: 0, prunedByFeasibility: 0, elapsedMs: 1, candidates: {} as never, combinations: 1, notes: [] });

  it('searches once per enabled goal with that goal off, and never touches the settings', async () => {
    const seen: { enabled: boolean[]; sec: number; closest: boolean; topN: number }[] = [];
    const search: DiagnosticSearch = (c, sec) => {
      seen.push({ enabled: c.constraints.map((x) => x.enabled), sec, closest: c.fallbackToClosest, topN: c.topN });
      const first = !c.constraints[0].enabled;
      return { promise: Promise.resolve(report('complete', first ? 120 : 100)), cancel() {} };
    };
    const before = JSON.stringify(cfg);
    const rows = await startGoalDiagnostic({ cfg, shownBest: 100, search, capSec: 30 }).promise;
    expect(JSON.stringify(cfg)).toBe(before);
    expect(diagnosticGoals(cfg)).toHaveLength(2);
    expect(rows).toHaveLength(2);
    expect(seen.map((s) => s.enabled)).toEqual([[false, false, true], [true, false, false]]);
    expect(seen.every((s) => s.sec === 15 && !s.closest && s.topN === 1)).toBe(true);
    expect(rows[0]).toMatchObject({ blocks: true, bestScore: 120, gain: 20, proven: true });
    expect(rows[1]).toMatchObject({ blocks: false, gain: 0 });
  });

  it('with nothing shown, any build without the goal counts; a goal alone that leaves no build does not', async () => {
    const search: DiagnosticSearch = (c) => ({ promise: Promise.resolve(c.constraints[0].enabled ? report('infeasible', null) : report('time-limit', 90, false)), cancel() {} });
    const rows = await startGoalDiagnostic({ cfg, shownBest: null, search }).promise;
    expect(rows[0]).toMatchObject({ blocks: true, bestScore: 90, proven: false });
    expect(rows[1]).toMatchObject({ blocks: false, bestScore: null });
  });

  it('stop leaves the rest skipped and cancels the running search', async () => {
    let cancelled = 0;
    let n = 0;
    const search: DiagnosticSearch = () => {
      n++;
      let resolve!: (r: SearchReport) => void;
      const promise = new Promise<SearchReport>((r) => (resolve = r));
      return { promise, cancel() { cancelled++; resolve(report('cancelled', 50, false)); } };
    };
    const h = startGoalDiagnostic({ cfg, shownBest: 100, search });
    await Promise.resolve();
    h.cancel();
    const rows = await h.promise;
    expect(cancelled).toBe(1);
    expect(n).toBe(1);
    expect(rows.map((r) => r.state)).toEqual(['skipped', 'skipped']);
    expect(rows.some((r) => r.blocks)).toBe(false);
  });
});
