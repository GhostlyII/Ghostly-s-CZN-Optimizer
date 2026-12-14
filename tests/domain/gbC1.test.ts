import { describe, expect, it } from 'vitest';
import gameTables from '@data/game/game-tables.json';
import { defaultPreset, presetGroup, presetLabel, recommendedPresets } from '@/domain/buildPresets';
import { averageRoll, recommendedSubstats, statValueModel } from '@/domain/calc/buildRank';
import { tiersByValue } from '@/domain/calc/gameBuildMath';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import { styledProfile, withPlayStyle } from '@/domain/playStyles';
import { prepareCharacter } from '@/domain/calc/stats';
import { BUNDLED_RAW, buildGameData, bundledGameData, mathAdditions } from '@/domain/gameData';
import { characterSetup } from '@/domain/calc/accountRanks';
import { defaultOptimizerConfig, PRESET_VERSION } from '@/domain/optimizer/prepare';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount, OPTIMIZER_PRESET_RESET, parseAccount, PRESET_RESET_5_NOTICE, PRESET_RESET_NOTICE } from '@/persistence/schema';
import type { BuildProfile, StatId } from '@/domain/types';

const gd = bundledGameData();
const game = (cid: string) => gd.profileById[`${cid}--game`];
const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('GB-C1 the game build is the recommended build', () => {
  it('has no guide-source build profile, and every character has exactly its game build', () => {
    expect(gd.profiles.filter((p) => p.source === 'prydwen-character-pages' || p.source === 'sproot-sheet')).toEqual([]);
    for (const c of gd.characters) expect(gd.profilesByCharacter[c.id].map((p) => p.id), c.id).toEqual([`${c.id}--game`]);
  });

  it('ignores a guide-source profile if one reappears in the data or an override', () => {
    const guide = { ...clone(game('beryl')), id: 'beryl--prydwen-x', name: 'Prydwen - X', source: 'prydwen-character-pages' } as BuildProfile;
    const sproot = { ...clone(game('beryl')), id: 'beryl--sproot', name: 'Sproot', source: 'sproot-sheet' } as BuildProfile;
    const a = buildGameData({ ...BUNDLED_RAW, profiles: { profiles: [guide, sproot] } });
    expect(a.errors).toEqual([]);
    expect(a.data!.profilesByCharacter.beryl.map((p) => p.id)).toEqual(['beryl--game']);
    const b = buildGameData(BUNDLED_RAW, { description: 'test', dataVersion: 'x', profiles: [guide] } as never);
    expect(b.data?.profileById['beryl--prydwen-x']).toBeUndefined();
    expect(b.data?.profilesByCharacter.beryl.map((p) => p.id)).toEqual(['beryl--game']);
  });

  it('labels the game build Recommended DPS or Recommended Support, with no Alternative group for one build', () => {
    for (const c of gd.characters) {
      const list = gd.profilesByCharacter[c.id];
      const p = list[0];
      expect(presetLabel(p, list), c.id).toBe(p.role === 'support' ? 'Recommended Support' : 'Recommended DPS');
      expect(presetGroup(p, list)).toBe('Recommended');
      expect(defaultPreset(list, gd.supportCharacters.includes(c.id))?.id).toBe(p.id);
    }
    // A second built-in build is an alternative; a custom build stays in its own group.
    const base = game('beryl');
    const alt = { ...clone(base), id: 'beryl--alt', name: 'Alt' };
    const custom = { ...clone(base), id: 'c1', name: 'Mine', custom: true };
    expect(recommendedPresets([base, alt]).damage?.id).toBe('beryl--game');
    expect(presetLabel(alt, [base, alt])).toBe('Alternative: Alt');
    expect(presetGroup(alt, [base, alt])).toBe('Alternative builds');
    expect(presetGroup(custom, [base, custom])).toBe('Custom builds');
  });

  it('the game build carries no copied guide text and takes the damage mix from the character focus', () => {
    for (const p of gd.profiles) {
      expect(p.name).toBe('Recommended');
      expect(JSON.stringify(p)).not.toMatch(/Prydwen|Sproot/);
      const f = gd.characterFocus[p.characterId];
      if (f) expect(p.damageMix).toMatchObject({ extraAttack: f.extraAttack, dot: f.dot });
    }
  });

  it('resets the Optimizer settings of built-in builds once (stamped), keeping custom builds, custom settings and all account data; Dahlia gets her new mix', () => {
    expect(OPTIMIZER_PRESET_RESET).toBe(PRESET_VERSION);
    const custom = { ...clone(game('rin')), id: 'custom-1', characterId: 'rin', name: 'Mine', custom: true, source: 'custom', basedOn: 'rin--prydwen' };
    const dahliaOld = defaultOptimizerConfig(gd, 'dahlia', game('dahlia'));
    dahliaOld.objective = { ...dahliaOld.objective, damageMix: { extraAttack: 0, dot: 0 } }; // Dahlia as saved under version 3
    const doc = {
      ...emptyAccount(),
      characters: {
        hugo: { ...defaultCharacterState(gd, 'hugo'), owned: true, level: 55, activeProfileId: 'hugo--prydwen', automaticProfileId: 'hugo--sproot-crit' },
        rin: { ...defaultCharacterState(gd, 'rin'), owned: true, activeProfileId: 'custom-1', playStyle: 'x' },
        hilde: { ...defaultCharacterState(gd, 'hilde'), owned: true, playStyle: 'fracture', automaticProfileId: 'hilde--game' },
      },
      customProfiles: [custom],
      optimizerConfigs: {
        hugo: { profileId: 'hugo--prydwen', objective: { kind: 'damage' }, topN: 7 },
        dahlia: dahliaOld,
        rin: { profileId: 'custom-1', objective: { kind: 'weighted' }, topN: 9 },
        olga: { profileId: null, objective: { kind: 'weighted' }, topN: 11 },
      },
    } as unknown as Record<string, unknown>;
    delete doc.optimizerPresetVersion; // an account saved before the reset existed
    const res = parseAccount(JSON.parse(JSON.stringify(doc)));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const a = res.value.account;
    // built-in configs are gone; custom ones and custom settings (no build) stay as they were
    expect(Object.keys(a.optimizerConfigs).sort()).toEqual(['olga', 'rin']);
    expect(a.optimizerConfigs.rin).toEqual({ profileId: 'custom-1', objective: { kind: 'weighted' }, topN: 9 });
    expect(a.optimizerConfigs.olga).toEqual({ profileId: null, objective: { kind: 'weighted' }, topN: 11 });
    // choices of built-in builds are cleared (the game build is the recommendation); a custom choice stays
    expect(a.characters.hugo.activeProfileId).toBeNull();
    expect(a.characters.hugo.automaticProfileId).toBeNull();
    expect(a.characters.hilde.automaticProfileId).toBeNull();
    expect(a.characters.rin.activeProfileId).toBe('custom-1');
    // everything else is untouched: level, play style, the custom build (only its display link "based on" now names the game build)
    expect(a.characters.hugo).toEqual({ ...JSON.parse(JSON.stringify(defaultCharacterState(gd, 'hugo'))), owned: true, level: 55, activeProfileId: null, automaticProfileId: null });
    expect(a.characters.hilde.playStyle).toBe('fracture');
    expect(a.characters.rin.playStyle).toBe('x');
    expect(a.customProfiles[0]).toEqual({ ...custom, basedOn: 'rin--game' });
    expect(a.optimizerPresetVersion).toBe(OPTIMIZER_PRESET_RESET);
    expect(res.value.issues.filter((i) => i === PRESET_RESET_NOTICE)).toHaveLength(1);
    // a second load changes nothing and shows no notice
    const again = parseAccount(JSON.parse(JSON.stringify(a)));
    expect(again.ok && again.value.account).toEqual(a);
    expect(again.ok && again.value.issues.includes(PRESET_RESET_NOTICE)).toBe(false);
    // Dahlia's settings regenerate from the new defaults: 0.7 Extra
    expect(characterSetup(gd, a, 'dahlia').cfg.objective.damageMix.extraAttack).toBe(0.7);
    // an account that already carries the stamp is left alone
    const stamped = parseAccount(JSON.parse(JSON.stringify({ ...doc, optimizerPresetVersion: OPTIMIZER_PRESET_RESET })));
    expect(stamped.ok && Object.keys(stamped.value.account.optimizerConfigs).sort()).toEqual(['dahlia', 'hugo', 'olga', 'rin']);
  });

  it('reset 5 (1.0 candidate 3): an account stamped 4 drops only Adelheid\'s built-in settings, once, with its own notice', () => {
    const adelheidOld = defaultOptimizerConfig(gd, 'adelheid', game('adelheid'));
    adelheidOld.objective = { ...adelheidOld.objective, kind: 'damage' }; // her old DPS goal
    const doc = {
      ...emptyAccount(),
      characters: { hugo: { ...defaultCharacterState(gd, 'hugo'), owned: true, automaticProfileId: 'hugo--game' }, adelheid: { ...defaultCharacterState(gd, 'adelheid'), owned: true, automaticProfileId: 'adelheid--game' } },
      customProfiles: [{ ...clone(game('rin')), id: 'custom-1', characterId: 'rin', name: 'Mine', custom: true, source: 'custom', basedOn: 'rin--prydwen' }],
      optimizerConfigs: {
        adelheid: adelheidOld,
        hugo: { profileId: 'hugo--game', objective: { kind: 'damage' }, topN: 7 },
      },
      optimizerPresetVersion: 4,
    } as unknown as Record<string, unknown>;
    const res = parseAccount(JSON.parse(JSON.stringify(doc)));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const a = res.value.account;
    expect(Object.keys(a.optimizerConfigs)).toEqual(['hugo']);
    expect(a.characters.hugo.automaticProfileId).toBe('hugo--game');
    expect(a.characters.adelheid.automaticProfileId).toBeNull();
    expect(a.customProfiles[0].basedOn).toBe('rin--prydwen'); // the full-reset relink does not run again
    expect(a.optimizerPresetVersion).toBe(OPTIMIZER_PRESET_RESET);
    expect(res.value.issues).toContain(PRESET_RESET_5_NOTICE);
    expect(res.value.issues).not.toContain(PRESET_RESET_NOTICE);
    expect(characterSetup(gd, a, 'adelheid').cfg.objective.kind).not.toBe('damage');
    const again = parseAccount(JSON.parse(JSON.stringify(a)));
    expect(again.ok && again.value.account).toEqual(a);
    expect(again.ok && again.value.issues.includes(PRESET_RESET_5_NOTICE)).toBe(false);
  });

  it('recommended sub-stats are exactly the game list (valid sub-stats only) plus what the math proved', () => {
    const pool = new Set(gd.substatPool);
    for (const c of gd.characters) {
      const p = game(c.id);
      const listed = recs[c.id].substats.filter((s) => pool.has(s as StatId));
      const rec = [...(recommendedSubstats(gd, p) ?? [])];
      // everything listed stays; anything beyond the list is a stat the math added for this character (for some play style)
      for (const s of listed) expect(rec, `${c.id} ${s}`).toContain(s);
      const extra = rec.filter((s) => !listed.includes(s));
      const proven = new Set(mathAdditions.filter((m) => m.characterId === c.id).map((m) => m.stat));
      for (const s of extra) expect(proven.has(s), `${c.id} ${s}`).toBe(true);
      if (!proven.size) expect([...rec].sort(), c.id).toEqual([...listed].sort());
    }
  });
});

describe('GB-C2 the math orders the game build', () => {
  const worth = (cid: string) => {
    const g = withPlayStyle(gd, cid); // the default play style's mix, as the math saw it
    const p = styledProfile(game(cid), cid);
    const cfg = defaultObjectiveConfig(g, p, gd.characterById[cid].attribute, p.defaultObjective === 'shield' ? 'profile' : 'weighted');
    const listed = p.substats!.tiers.flatMap((t) => t.stats).filter((st) => recs[cid].substats.includes(st)); // the game's list as the math first saw it (without what it added)
    const flat = { ...p, substats: { raw: '', tiers: [{ stats: listed, rel: null }] } };
    const m = statValueModel(g, prepareCharacter(g, cid, undefined), cfg, flat);
    return (s: StatId) => (m.perUnit[s] ?? 0) * averageRoll(g, s);
  };

  it('puts the highest-value stat in the top tier for every character, and never orders against value', () => {
    for (const c of gd.characters) {
      const tiers = styledProfile(game(c.id), c.id).substats!.tiers;
      const w = worth(c.id);
      const order = tiers.flatMap((t) => t.stats);
      const top = Math.max(...order.map(w));
      expect(Math.max(...tiers[0].stats.map(w)), c.id).toBeGreaterThanOrEqual(top * 0.95 - 1e-9);
      // each tier is worth no more than the one before it
      for (let i = 1; i < tiers.length; i++) expect(Math.max(...tiers[i].stats.map(w)), `${c.id} tier ${i}`).toBeLessThanOrEqual(Math.min(...tiers[i - 1].stats.map(w)) + 1e-9);
    }
  });

  it('tiersByValue: near-ties share a tier, clear gaps start the next, worthless stats come last', () => {
    expect(
      tiersByValue([
        { stat: 'atkFlat', value: 5 },
        { stat: 'critRate', value: 10 },
        { stat: 'critDmg', value: 9.8 },
        { stat: 'hpFlat', value: 0 },
        { stat: 'hpPct', value: 0 },
      ]),
    ).toEqual([
      { stats: ['critRate', 'critDmg'], rel: null },
      { stats: ['atkFlat'], rel: '>' },
      { stats: ['hpFlat', 'hpPct'], rel: '>>' },
    ]);
  });

  it('a DPS character with Crit in its list has a crit stat on top, not a defence stat', () => {
    for (const cid of ['kayron', 'lucas', 'rin', 'tenebria']) expect(game(cid).substats!.tiers[0].stats.some((s) => s === 'critRate' || s === 'critDmg'), cid).toBe(true);
  });

  it('supports whose kit has a shield or heal open on the Shield / Heal goal; the rest stay weighted', () => {
    const supports = gd.profiles.filter((p) => p.role === 'support');
    expect(supports.length).toBeGreaterThan(0);
    for (const p of supports) {
      const kit = gd.kits[p.characterId];
      const hasValue = !!kit?.gives.some((t) => t === 'shield' || t === 'heal') || (gd.supportRoles[p.characterId] ?? []).some((r) => r === 'shield' || r === 'heal');
      expect(p.defaultObjective, p.characterId).toBe(hasValue ? 'shield' : 'weighted');
      if (hasValue) expect(defaultObjectiveConfig(gd, p, gd.characterById[p.characterId].attribute).kind).toBe('shield');
    }
    // A DPS build is unaffected: the weighted goal by default.
    expect(defaultObjectiveConfig(gd, game('kayron'), gd.characterById.kayron.attribute).kind).toBe('weighted');
  });

  it('a stat outside the game list counts only when it is worth at least the least useful listed stat (Rossweisse Extra DMG stays out at E0)', () => {
    expect(game('rossweisse').substats!.tiers.flatMap((t) => t.stats)).not.toContain('extraDmg');
    for (const m of mathAdditions) {
      expect(recs[m.characterId].substats, `${m.characterId} ${m.stat}`).not.toContain(m.stat);
      expect(m.value).toBeGreaterThanOrEqual(m.lowestGameValue);
      expect(m.stat).not.toBe('egoRecovery');
    }
  });
});
