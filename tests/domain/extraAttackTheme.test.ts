import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, judgeRelic } from '@/domain/relics/advisor';
import { bundledGameData } from '@/domain/gameData';
import { relicData } from '@/domain/relics/relics';
import { damagingFocusCards, extraAttackFocusCard } from '@/domain/relics/saveDataFocus';
import { qualifies } from '@/domain/relics/damageEstimate';

const gd = bundledGameData();
const who = (id: string) => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id))!;
const named = (n: string) => relicData.items.find((x) => x.name === n)!;

// Round 5b (the owner 2026-12-12): Selena's Save Data theme is Extra Attack; her Mark / Coordinated hits count in the relic estimate.
describe('Save Data Extra Attack theme', () => {
  it('adds a stand-in Extra Attack card for Selena next to Drone Bombing', () => {
    const extra = extraAttackFocusCard('selena');
    expect(extra?.id.endsWith('#extra')).toBe(true);
    expect(damagingFocusCards('selena').map((c) => c.name)).toEqual(['Drone Bombing', extra!.name]);
  });
  it('ranks Criticism of Discord over Dark Grip\'s Claws, and Second Method fits', () => {
    const s = who('selena');
    expect(adviseRelics(s, {}).find((x) => x.slot === 'weapon')?.pick?.item.name).toBe('Criticism of Discord');
    expect(judgeRelic(named('Second Method'), s).fit).toBe('fits');
    expect(judgeRelic(named('Dark Grip’s Claws'), s).gain!.gain).toBeLessThan(judgeRelic(named('Criticism of Discord'), s).gain!.gain);
  });
  it('lets only Extra Attack limits reach the stand-in (no cost / type / Basic limit)', () => {
    const extra = extraAttackFocusCard('selena')!;
    expect(extra.name).toMatch(/\(Extra Attack\)$/);
    const fx = (cards: object) => ({ kind: 'damageAmount', eff: 'x', value: 10, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_OWNER', cards: { types: [], talents: [], egoTypes: [], rarity: [], ...cards } }) as never;
    expect(qualifies(fx({ extraOnly: true }), extra, '').ok).toBe(true);
    expect(qualifies(fx({ maxCost: 0, minCost: 0 }), extra, '').ok).toBe(false);
    expect(qualifies(fx({ basicOnly: true }), extra, '').ok).toBe(false);
    expect(qualifies(fx({ types: ['CARD_ATK'] }), extra, '').ok).toBe(false);
  });
  it('adds nothing for a character without the theme', () => {
    expect(extraAttackFocusCard('amir')).toBeNull();
  });
});
