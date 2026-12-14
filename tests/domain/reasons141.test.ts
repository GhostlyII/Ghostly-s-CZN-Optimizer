import { beforeEach, describe, expect, it } from 'vitest';
import { advisorCharacter, buildRoleOf, clearRelicAdvisorCache, judgeRelic, type AdvisorCharacter } from '@/domain/relics/advisor';
import { plainReason, scalingOf } from '@/domain/relics/kitGain';
import { kitOf, mainCard, type KitCard } from '@/domain/relics/kit';
import { bundledGameData } from '@/domain/gameData';
import { relicData, type RelicItem } from '@/domain/relics/relics';

// 5.0.141 P3: relic reasons in plain words (scaling type, the piece's own number, the hit it changes).
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const DISCORD = relic('eq_pub_038'); // +18% Attack
const OBSIDIAN = relic('eq_pub_006'); // +12% Damage Amount
const DICE = relic('eq_pub_043'); // +8% Max HP
const OPE = relic('eq_ds05_007'); // +3% Crit DMG per Bind stack
// Anika's default play style is a support one (GB-C11); these checks judge her on her Damage style.
const ANIKA_DAMAGE = { characters: { anika: { playStyle: 'damage' } }, customProfiles: [] };
const who = (id: string): AdvisorCharacter => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, ANIKA_DAMAGE, id), null)!;
/** A copy of an accessory-like piece with one always-on stat line (and the matching effect). */
const withStat = (id: string, stat: 'atkPct' | 'defPct' | 'critRate' | 'critDmg', value: number): RelicItem => ({
  ...DISCORD,
  id,
  cardFilters: [],
  lines: [{ text: `+${value}% ${stat}`, scope: 'self', kinds: ['stat'], keywords: [], structuredTargets: [], stats: [{ stat, value }], statsOnly: true }],
  effects: [{ kind: stat, eff: stat, value, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_OWNER' }],
});
const defScaler = gd.characters.map((c) => c.id).find((id) => who(id).role === 'dps' && scalingOf(mainCard(kitOf(id))) === 'DEF');

beforeEach(() => clearRelicAdvisorCache());

describe('plain reasons for a stat piece', () => {
  it('an ATK scaler: Attack adds to each hit of the card the gain is named for', () => {
    expect(judgeRelic(DISCORD, who('renoa')).reasons[0]).toBe("Attack adds about +18.0% damage per Dirge Bullet hit.");
  });

  it('the reason names the Defense bonus for Defense-Based damage', () => {
    expect(defScaler, 'the data has a Defense-Based damage dealer').toBeTruthy();
    const c = who(defScaler!);
    const v = judgeRelic(withStat('x-def', 'defPct', 12), c);
    expect(v.fit).toBe('fits');
    expect(v.reasons[0]).toMatch(/^Defense adds about \+\d+\.\d% damage (per .+ hit|across the Save Data cards on average)\.$/);
    expect(v.reasons[0]).not.toMatch(/ATK-scaling/);
  });

  it('Damage Amount raises all of the damage', () => {
    expect(judgeRelic(OBSIDIAN, who('anika')).reasons[0]).toBe("Damage Amount adds about +12.0% damage per Ignition Slash hit.");
  });

  it('Crit DMG names the hit and states the gain once', () => {
    const v = judgeRelic(withStat('x-cd', 'critDmg', 12), who('renoa'));
    expect(v.reasons[0]).toMatch(/^Crit DMG adds about \+\d+\.\d% damage per Dirge Bullet hit\.$/);
  });

  it('a stacking piece keeps its talent reason; a stacking number is written at its resolved stacks', () => {
    // The talent match decides the real piece (Bind cards); the plain sentence is for pieces the text cannot decide.
    expect(judgeRelic(OPE, who('rossweisse')).reasons[0]).toBe('Rossweisse has Bind cards (Sword Tassel); each one stacked counts.');
    // 10 Bind stacks x +3% Crit DMG = +30%: the number the sentence shows is the piece's own value with its stacks.
    expect(plainReason({ name: 'Rossweisse', stats: [{ stat: 'critDmg', value: 30 }], gain: 6.5, card: null })).toBe("Crit DMG adds about +6.5% damage.");
  });

  it('no fit: a stat the damage does not use, with the name and no pronoun', () => {
    expect(judgeRelic(DICE, who('anika')).reasons[0]).toBe("Anika's damage scales with Attack. This relic's Max HP adds no damage.");
  });

  it('a DoT-only or Extra-Attack-only card names the card and its hits in plain words (no "only ... damage gains")', () => {
    const card = (kind: 'dot' | 'extra'): KitCard => ({ id: 'x', name: 'Test', role: 'start', of: null, epiphany: null, cost: 1, category: 'CARD_ATK', rarity: 'x', talents: [], text: '', effects: [{ kind: 'damage', value: 100, valueType: 'VALUE_COMMON', [kind]: true }] });
    const base = { name: 'Fei', stats: [{ stat: 'damageAmount', value: 20 }], gain: 25 };
    // Changed 2026-12-12 (the owner, item 6): was "This relic adds about +25.0% damage; only DoT damage gains (your build)." (same number, now the relic's own number and the card named).
    expect(plainReason({ ...base, card: card('dot') })).toBe("Damage Amount adds about +25.0% damage over time to Fei's Test.");
    // Changed 2026-12-12: was "...; only Extra Attack damage gains (your build)."
    expect(plainReason({ ...base, card: card('extra') })).toBe("Damage Amount adds about +25.0% Extra Attack damage to Fei's Test.");
    // Changed 2026-12-12: was "Fei is an ATK-scaling DPS, so this relic's Attack adds about +25.0% damage; only Extra Attack damage gains (your build)."
    expect(plainReason({ ...base, card: card('extra'), stats: [{ stat: 'atkPct', value: 12 }] })).toBe("Attack adds about +25.0% Extra Attack damage to Fei's Test.");
    for (const k of ['dot', 'extra'] as const) expect(plainReason({ ...base, card: card(k) })).not.toMatch(/only .* damage gains/i);
  });

  it('a card with damage over time and normal hits says plainly that a Crit piece leaves the damage over time alone', () => {
    const mixed: KitCard = { id: 'm', name: 'Mixed', role: 'start', of: null, epiphany: null, cost: 1, category: 'CARD_ATK', rarity: 'x', talents: [], text: '', effects: [{ kind: 'damage', value: 100, valueType: 'VALUE_COMMON' }, { kind: 'damage', value: 50, valueType: 'VALUE_COMMON', dot: true }] };
    const r = plainReason({ name: 'Fei', stats: [{ stat: 'critDmg', value: 30 }], gain: 6.5, card: mixed });
    expect(r).toMatch(/Fei's damage over time stays the same\.$/);
  });
});
