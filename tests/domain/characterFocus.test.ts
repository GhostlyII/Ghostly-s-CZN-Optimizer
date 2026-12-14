import { describe, expect, it } from 'vitest';
import { BUNDLED_RAW, buildGameData, bundledGameData } from '@/domain/gameData';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import { uptimeKey } from '@/domain/calc/sets';

const gd = bundledGameData();
const profileOf = (cid: string) => gd.profilesByCharacter[cid][0];

describe('character focus defaults (character-focus.json)', () => {
  it('has shares for every released character', () => {
    expect(Object.keys(gd.characterFocus).sort()).toEqual(gd.characters.map((c) => c.id).sort());
  });

  it("uses the deck's damage mix: Olga is 79% DoT (Agony 10% + Fracture 69%), not 100%", () => {
    const o = defaultObjectiveConfig(gd, profileOf('olga'), 'justice');
    expect(o.damageMix.dot).toBeCloseTo(0.79, 6);
    expect(o.damageMix.extraAttack).toBe(0);
    expect(defaultObjectiveConfig(gd, profileOf('diana'), 'passion').damageMix.extraAttack).toBeCloseTo(0.8, 6);
  });

  it("uses the deck's set shares; sets the deck does not use start at 0; Cursed Corpse stays on the team default without own Agony", () => {
    const o = defaultObjectiveConfig(gd, profileOf('olga'), 'justice');
    const st = gd.setById['sanguine-thorn'];
    st.effects.forEach((e, i) => e.kind !== 'stat' && expect(o.uptimes[uptimeKey('sanguine-thorn', i)]).toBe(1));
    expect(o.uptimes[uptimeKey('battlefield-evolution', 0)]).toBe(0);
    // Olga applies Agony herself, so her deck share counts; Diana does not, so the generic share stays.
    expect(o.uptimes[uptimeKey('cursed-corpse', 0)]).toBe(1);
    const d = defaultObjectiveConfig(gd, profileOf('diana'), 'passion');
    const cc = gd.setById['cursed-corpse'].effects[0];
    expect(cc.kind).not.toBe('stat');
    expect(d.uptimes[uptimeKey('cursed-corpse', 0)]).toBe(cc.kind === 'stat' ? NaN : cc.defaultUptime);
  });

  it("keeps a custom profile's own damage mix", () => {
    const custom = { ...profileOf('olga'), id: 'olga--mine', custom: true, damageMix: { extraAttack: 0, dot: 1, estimate: true, why: 'mine' } };
    expect(defaultObjectiveConfig(gd, custom, 'justice').damageMix.dot).toBe(1);
  });

  it('rejects broken focus data instead of loading it', () => {
    const bad = JSON.parse(JSON.stringify(BUNDLED_RAW.characterFocus));
    bad.characters.olga.dot = 0.5;
    bad.characters.nobody = { ...bad.characters.diana };
    const { data, errors } = buildGameData({ ...BUNDLED_RAW, characterFocus: bad });
    expect(data).toBeNull();
    expect(errors).toEqual(expect.arrayContaining([expect.stringContaining('olga dot is not agony + fracture'), expect.stringContaining('unknown character nobody')]));
  });
});
