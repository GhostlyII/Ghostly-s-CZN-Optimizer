import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { defaultPreset, presetLabel, recommendedPresets } from '@/domain/buildPresets';
import { characterSetup, recommendationConfig, switchPresetConfig } from '@/domain/calc/accountRanks';
import { defaultOptimizerConfig, buildCandidatePool, buildSearchRequest, PRESET_VERSION } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import { bruteForceTopN } from '@/domain/optimizer/bruteForce';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount } from '@/persistence/schema';
import { recommendedSubstats } from '@/domain/calc/buildRank';

const gd = bundledGameData();
describe('simplified recommended presets', () => {
  // The guides' Prydwen / Sproot builds are gone (game round, 2026-12-05): the game's build is the recommended one, a second built-in build would be an alternative.
  it('offers primary DPS characters one recommended damage role, with a second built-in build kept as an alternative', () => {
    const profiles = gd.profilesByCharacter.hugo;
    const rec = recommendedPresets(profiles);
    expect(rec.damage?.source).toBe('game-files');
    expect(rec.support).toBeNull();
    expect(presetLabel(rec.damage!, profiles)).toBe('Recommended DPS');
    const second = { ...profiles[0], id: 'hugo--second', name: 'Second' };
    expect(presetLabel(second, [...profiles, second])).toMatch(/^Alternative:/);
  });
  it('offers supported DPS and Support roles without changing team role classification', () => {
    const game = gd.profilesByCharacter.tiphera[0];
    expect(recommendedPresets([game]).support?.id).toBe('tiphera--game');
    expect(recommendedPresets([game]).damage).toBeNull();
    const offensive = { ...game, id: 'tiphera--alt', role: 'dps-def' as const, defaultObjective: 'damage' as const };
    const rec = recommendedPresets([offensive, game]);
    expect(rec.damage?.id).toBe('tiphera--alt');
    expect(rec.support?.id).toBe('tiphera--game');
    expect(defaultPreset([offensive, game], true)?.id).toBe(rec.support!.id);
    expect(gd.supportCharacters).toContain('adelheid');
    expect(gd.damageDealers).not.toContain('tiphera');
  });
  it('gives Tressa no Support preset; her game stat pool gained Crit in the 2026-11-12 patch', () => {
    // Until 2026-11 the game's Equip Recommended pool had no Crit, so her game profile read as support; the
    // 2026-11-12 game files add Crit Rate / Crit DMG to it, and it now reads as DPS like the guides.
    const game = gd.profilesByCharacter.tressa.find(p => p.source === 'game-files')!;
    expect(game.substats?.tiers.flatMap(t => t.stats)).toEqual(expect.arrayContaining(['critRate', 'critDmg']));
    expect(game.role).not.toBe('support');
    expect(recommendedPresets(gd.profilesByCharacter.tressa).support).toBeNull();
  });
  it('recommends the game build, never a custom one, and nothing when there is no build', () => {
    const [game] = gd.profilesByCharacter.hugo;
    const custom = { ...game, id: 'custom-1', custom: true, name: 'Mine', source: 'custom' };
    expect(recommendedPresets([custom, game]).damage?.id).toBe(game.id);
    expect(recommendedPresets([custom])).toEqual({ damage: null, support: null });
    expect(recommendedPresets([])).toEqual({ damage: null, support: null });
  });
  it('refreshes an old automatic source/default while preserving locks, goals and explicit advanced modes', () => {
    const account = emptyAccount(); const cid = 'hugo';
    // an old automatic choice that no longer exists (the guide's Sproot build): the recommended preset takes over
    const old = { ...gd.profileById['hugo--game'], id: 'hugo--sproot', source: 'sproot-sheet' };
    account.characters[cid] = { ...defaultCharacterState(gd, cid), automaticProfileId: old.id };
    const saved = defaultOptimizerConfig(gd, cid, old); delete saved.presetVersion;
    saved.objective.basis = 'kit'; saved.pool.slotLocks = { shock: 'keep-this-piece' };
    account.optimizerConfigs[cid] = saved;
    const setup = characterSetup(gd, account, cid);
    expect(setup.profile?.source).toBe('game-files');
    expect(setup.cfg.objective.basis).toBe('kit');
    expect(setup.cfg.presetVersion).toBe(PRESET_VERSION);
    expect(setup.cfg.pool.slotLocks).toEqual(saved.pool.slotLocks);
    for (const c of saved.constraints.filter(x => x.enabled)) expect(setup.cfg.constraints).toContainEqual(c);
    saved.objective.kind = 'hp';
    expect(characterSetup(gd, account, cid).cfg.objective.kind).toBe('hp');
  });
  it('keeps explicit alternatives and versioned customization intact', () => {
    const account = emptyAccount(); const cid = 'hugo';
    const alt = { ...gd.profileById['hugo--game'], id: 'custom-hugo-alt', name: 'Mine', source: 'custom', custom: true };
    account.customProfiles = [alt];
    account.characters[cid] = { ...defaultCharacterState(gd, cid), activeProfileId: alt.id };
    const cfg = defaultOptimizerConfig(gd, cid, alt); cfg.objective.weights.atk = 2.8;
    account.optimizerConfigs[cid] = cfg;
    expect(characterSetup(gd, account, cid).profile?.id).toBe(alt.id);
    expect(characterSetup(gd, account, cid).cfg.objective.weights.atk).toBe(2.8);
    expect(recommendationConfig(gd, cid, alt, account.settings, cfg, true)).toBe(cfg);
    account.characters[cid].activeProfileId = null;
    const recommended = characterSetup(gd, account, cid);
    expect(recommended.profile?.source).toBe('game-files');
    expect(recommended.cfg.profileId).toBe(recommended.profile?.id);
    expect(recommended.cfg.objective.weights.atk).not.toBe(2.8);
  });
  it('keeps conflicting secondary recommendations separate', () => {
    // No other build's list is merged into the game build's (the old Sproot merge is gone).
    const primary = gd.profileById['hugo--game'];
    const secondary = { ...primary, id: 'hugo--second', source: 'sproot-sheet', substats: { raw: 'HP > Extra DMG > Crit', tiers: [{ stats: ['hpFlat' as const], rel: null }, { stats: ['critRate' as const], rel: '>' as const }, { stats: ['extraDmg' as const], rel: '>' as const }] } };
    const data = { ...gd, profilesByCharacter: { ...gd.profilesByCharacter, hugo: [primary, secondary] } };
    expect(recommendedSubstats(data, primary)?.has('hpFlat')).toBe(false);
  });
  it('never replaces a current custom set requirement with the recommended source defaults', () => {
    const account = emptyAccount();
    const cfg = defaultOptimizerConfig(gd, 'renoa', null);
    cfg.setRequirement = { mode: 'options', options: [{ label: 'My rule', sets: [{ setId: 'sanguine-thorn', pieces: 4 }] }] };
    account.optimizerConfigs.renoa = cfg;
    expect(characterSetup(gd, account, 'renoa').cfg.setRequirement).toEqual(cfg.setRequirement);
  });
  it('moves 5.0.94-5.0.95 all-guide defaults to kit damage for DPS builds, keeping weights and Support on guide', () => {
    const hugo = gd.profileById['hugo--game'];
    const v1 = { ...defaultOptimizerConfig(gd, 'hugo', hugo), presetVersion: 1 };
    v1.objective = { ...v1.objective, basis: 'guide', weights: { ...v1.objective.weights, atk: 2.5 } };
    const up = recommendationConfig(gd, 'hugo', hugo, emptyAccount().settings, v1);
    expect(up.objective.basis).toBe('kit');
    expect(up.objective.weights.atk).toBe(2.5);
    expect(up.presetVersion).toBe(PRESET_VERSION);
    const sup = gd.profileById['adelheid--game'];
    const v1s = { ...defaultOptimizerConfig(gd, 'adelheid', sup), presetVersion: 1 };
    v1s.objective = { ...v1s.objective, basis: 'guide' };
    expect(recommendationConfig(gd, 'adelheid', sup, emptyAccount().settings, v1s).objective.basis).toBe('guide');
    // An offensive build of a team support scores by kit damage (the owner, 2026-11-04).
    expect(defaultOptimizerConfig(gd, 'adelheid', { ...sup, id: 'adelheid--alt', role: 'dps-def', defaultObjective: 'damage' }).objective.basis).toBe('kit');
    // A current-version explicit basis choice stays.
    const chosen = { ...defaultOptimizerConfig(gd, 'hugo', hugo) }; chosen.objective = { ...chosen.objective, basis: 'guide' };
    expect(recommendationConfig(gd, 'hugo', hugo, emptyAccount().settings, chosen, true).objective.basis).toBe('guide');
  });
  it('switches build type the same way on every path: build settings replaced, player choices kept', () => {
    const settings = emptyAccount().settings; const cid = 'adelheid';
    const to = gd.profileById['adelheid--game']; const from = { ...to, id: 'adelheid--alt', role: 'dps-def' as const, defaultObjective: 'damage' as const };
    const saved = defaultOptimizerConfig(gd, cid, from);
    saved.pool = { ...saved.pool, slotLocks: { shock: 'keep-this-piece' }, minLevel: 3, mainStats: { ideal: ['atkPct'] } };
    saved.topN = 7;
    saved.constraints = [...saved.constraints, { stat: 'hp', basis: 'screen', min: 9000, enabled: true, note: 'Mine' }];
    const out = switchPresetConfig(gd, cid, to, settings, saved, from);
    const fresh = defaultOptimizerConfig(gd, cid, to);
    expect(out.profileId).toBe(to.id);
    expect(out.objective).toEqual(fresh.objective);
    expect(out.setRequirement).toEqual(fresh.setRequirement);
    expect(out.pool.mainStats).toEqual(fresh.pool.mainStats);
    expect(out.pool.slotLocks).toEqual(saved.pool.slotLocks);
    expect(out.pool.minLevel).toBe(3);
    expect(out.topN).toBe(7);
    expect(out.constraints).toContainEqual(saved.constraints.at(-1));
    // The old build's untouched optional targets leave with it; the new build's arrive.
    for (const t of from.targets.filter(t => !to.targets.some(n => n.stat === t.stat))) expect(out.constraints.some(c => c.stat === t.stat && c.note === t.note && !c.enabled), t.stat).toBe(false);
    for (const t of to.targets) expect(out.constraints.some(c => c.stat === t.stat), t.stat).toBe(true);
    // The implicit path (back to the recommended preset) gives the same result as an explicit switch.
    expect(recommendationConfig(gd, cid, to, settings, saved, true, [from, to])).toEqual(out);
    expect(recommendationConfig(gd, cid, to, settings, saved, false, [from, to])).toEqual(out);
  });
  it('uses kit damage for DPS and guide priorities for Support across all 41 presets and matches exhaustive inventory search', () => {
    let count = 0;
    for (const ch of gd.characters) for (const profile of gd.profilesByCharacter[ch.id]) {
      const cfg = defaultOptimizerConfig(gd, ch.id, profile); cfg.constraints = []; cfg.topN = 3;
      expect(cfg.objective.basis, profile.id).toBe(profile.role === 'support' ? 'guide' : 'kit');
      expect('mainStatWeights' in cfg.objective).toBe(false);
      const layout: string[] = [];
      for (const set of profile.setOptions[0]?.sets ?? []) for (let i=0; i<set.pieces; i++) layout.push(set.setId);
      const flex = gd.sets.filter(s => s.pieces === 2 && !layout.includes(s.id));
      while (layout.length < 6) { const id=flex.shift()!.id; layout.push(id,id); }
      const inv = gd.slots.flatMap((slot,i) => generateFragments(gd, { count: 3, seed: 11050+i, slots: [slot.id], sets: [layout[i]], levels: 'max', idPrefix: slot.id }));
      const req = buildSearchRequest(gd, ch.id, undefined, emptyAccount().settings, cfg, buildCandidatePool(inv, ch.id, cfg.pool), 'preset');
      const report=runSearch(req); const brute=bruteForceTopN(gd, req, inv);
      expect(report.proven, profile.id).toBe(true); expect(brute.length, profile.id).toBeGreaterThan(0);
      expect(report.results.length, profile.id).toBe(brute.length);
      report.results.forEach((r,i) => expect(r.score, profile.id).toBeCloseTo(brute[i].score,6));
      count++;
    }
    expect(count).toBe(41); // one game build per character (was 133 with the guides' builds)
  });
});
