import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generatedTeams, teamOptions, type TeamQuery } from '@/domain/teams/recommend';
import { advisorCharacter, adviseRelics, clearRelicAdvisorCache } from '@/domain/relics/advisor';
import { CHAOS_WORLDS } from '@/domain/relics/relics';
import { componentsFromMix } from '@/domain/calc/kit';
import gameTables from '@data/game/game-tables.json';

const gd = bundledGameData();
const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const dahlia = () => advisorCharacter('dahlia', recs.dahlia?.substats ?? null, 'dps-atk')!;
const weaponPick = (chaos: string | null) => adviseRelics(dahlia(), { chaos }).find((s) => s.slot === 'weapon')!;

describe('5.0.143: Dahlia weapon pick (the owner, 2026-12-02)', () => {
  it('Fragment of Condensed Radiance is her pick in Chaos 10 (newest), Second Method the first alternative', () => {
    clearRelicAdvisorCache();
    // 5.0.144: no longer also in "All Chaos worlds" - see the next test.
    for (const chaos of [null, 'chaos_10']) {
      const w = weaponPick(chaos);
      expect(w.pick?.item.id).toBe('eq_g05_002');
      expect(w.pick?.reasons.at(-1)).toContain('Best in slot in the game');
      expect(w.alternatives[0]?.item.id).toBe('eq_pub_001');
      expect(w.alternatives.some((a) => a.item.id === 'eq_g05_002')).toBe(false);
    }
  });
  it('other Chaos worlds (no Fragment in the pool) keep the estimate pick', () => {
    const other = CHAOS_WORLDS.find((w) => w !== 'chaos_10')!;
    expect(weaponPick(other).pick?.item.id).toBe('eq_pub_001');
    expect(weaponPick(other).estimateGain).toBeUndefined();
  });
  it('the in-game pick does not move the All Chaos worlds choice (damage first, 2026-12-12)', () => {
    // 2026-12-12 (the owner): "All Chaos worlds" ranks by the total estimated damage gain of the regular picks; in-game picks only break a tie. Was chaos_08 + Key of Sleep (+40%).
    // Round 2f revised (2026-12-12, element and Extra DMG separate again, no generic pool): Key of Sleep's +40% Damage Amount counts in full; Fragment + Crown + Cube in Chaos 10 still wins: all -> chaos_10 + the Fragment.
    const all = weaponPick('all');
    expect(all.world).toBe('chaos_10');
    expect(all.pick?.item.id).toBe('eq_g05_002');
    expect(weaponPick('chaos_10').pick?.item.id).toBe('eq_g05_002'); // the Fragment is still her pick inside Chaos 10
  });
});

describe('5.0.143: Dahlia as a Sub-DPS', () => {
  const owned = new Set(gd.characters.map((c) => c.id));
  const q: TeamQuery = { weaknesses: ['justice'], owned, value: () => 0, count: 5, noShared: false };
  it('has the Buff role and Rossweisse / Blazebell as partners', () => {
    expect(gd.supportRoles.dahlia).toEqual(['buff']);
    expect(gd.synergies.dahlia).toEqual(['rossweisse', 'blazebell']);
  });
  it("the game's own Shavrakhar team Rossweisse + Blazebell + Dahlia is a Justice team with Rossweisse as Main DPS and Dahlia as Sub DPS", () => {
    const t = teamOptions(gd, q, 'justice').find((x) => x.members.includes('dahlia') && x.members.includes('blazebell') && x.members.includes('rossweisse'));
    expect(t).toBeTruthy();
    expect(t!.kind).toBe('game'); // the game's party comes first; Prydwen lists the same team (2026-12-03), shown once with both attributions
    expect(t!.attribution.community).toEqual(['Prydwen'])
    expect(t!.main).toBe('rossweisse');
    expect(t!.roles.find((r) => r.characterId === 'dahlia')!.roles).toContain('Sub DPS');
  });
  it("her partner links put her in Rossweisse's generated teams", () => {
    expect(generatedTeams(gd, q, 'rossweisse', 6).some((t) => t.members.includes('dahlia'))).toBe(true);
  });
  it('Justice teams offer Dahlia as a teammate, not only as Main DPS', () => {
    const opts = teamOptions(gd, q, 'justice');
    expect(opts.some((o) => o.main !== 'dahlia' && o.members.includes('dahlia'))).toBe(true);
  });
});

describe('5.0.143: DoT parts', () => {
  it('the DoT share that is not Agony is Fracture', () => {
    const parts = componentsFromMix({ extraAttack: 0, dot: 0.8, agony: 0.1 });
    expect(parts.map((p) => p.label)).toEqual(['Direct hits', 'Fracture', 'Agony']);
    expect(parts.filter((p) => p.dot).length).toBe(2);
  });
});

describe('2026-12-11: Rossweisse accessory pick (the owner)', () => {
  const ross = () => advisorCharacter('rossweisse', recs.rossweisse?.substats ?? null, 'dps-atk')!;
  const accessory = (chaos: string | null) => adviseRelics(ross(), { chaos }).find((s) => s.slot === 'accessory')!;
  it('Overloaded Power Engine is her pick in Chaos 10 (newest), ahead of Heart of the Jewel', () => {
    clearRelicAdvisorCache();
    for (const chaos of [null, 'chaos_10']) {
      const a = accessory(chaos);
      expect(a.pick?.item.id).toBe('eq_ds05_007');
      expect(a.pick?.reasons.at(-1)).toContain('In-game pick: Overloaded Power Engine');
      expect(a.alternatives.some((x) => x.item.id === 'eq_pub_036')).toBe(true);
    }
  });
  it('in a world without Overloaded Power Engine the estimate pick stands', () => {
    clearRelicAdvisorCache();
    const other = CHAOS_WORLDS.find((w) => w !== 'chaos_10')!;
    expect(accessory(other).pick?.item.id).not.toBe('eq_ds05_007');
  });
});
