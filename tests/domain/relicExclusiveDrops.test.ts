import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf } from '@/domain/relics/advisor';
import { bundledGameData } from '@/domain/gameData';
import { relicData, type RelicItem, type RelicSlot } from '@/domain/relics/relics';

const gd = bundledGameData();
const who = (id: string) => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id))!;
const source = relicData.items.find((item) => item.id === 'eq_pub_039')!;

function attackPick(id: string, slot: RelicSlot, value: number, group?: string): RelicItem {
  return {
    ...source,
    id,
    slot,
    rarity: 'legend', // not Unique: only one Unique can be equipped (tested in its own case)
    noStack: false,
    effects: [{
      kind: 'atkPct',
      eff: 'NB_STAT_UP_OWNER',
      value,
      valueType: 'VALUE_COMMON',
      attrs: [],
      condition: null,
      target: 'TARGET_UNIT_OWNER',
    }],
    cardFilters: [],
    lines: [{
      text: `+${value}% Attack`,
      scope: 'self',
      kinds: ['stat'],
      statsOnly: true,
      keywords: [],
      structuredTargets: [],
      stats: [{ stat: 'atkPct', value }],
    }],
    obtain: { ...source.obtain!, exclusiveDropGroup: group },
  };
}

describe('single-drop encounter advice', () => {
  it('keeps the drop that gives the strongest complete build and fills the other slots', () => {
    const pool = [
      attackPick('weapon-drop', 'weapon', 30, 'one'),
      attackPick('weapon-fill', 'weapon', 29),
      attackPick('armor-drop', 'armor', 20, 'one'),
      attackPick('armor-fill', 'armor', 1),
      attackPick('accessory-drop', 'accessory', 19, 'one'),
      attackPick('accessory-fill', 'accessory', 18, 'another'),
    ];
    const advice = adviseRelics(who('rin'), { pool });
    expect(advice.map(({ pick }) => pick?.item.id)).toEqual(['weapon-fill', 'armor-drop', 'accessory-fill']);
    expect(advice.flatMap(({ alternatives, situational }) => [...alternatives, ...situational])
      .map(({ item }) => item.id)).not.toContain('weapon-drop');
    expect(advice.find(({ slot }) => slot === 'accessory')!.alternatives.map(({ item }) => item.id))
      .not.toContain('accessory-drop');
  });

  it('equips at most one Unique relic and keeps the stronger build', () => {
    const unique = (item: RelicItem): RelicItem => ({ ...item, rarity: 'unique' });
    const pool = [
      unique(attackPick('weapon-unique', 'weapon', 40)),
      attackPick('weapon-fill', 'weapon', 5),
      unique(attackPick('armor-unique', 'armor', 10)),
      attackPick('armor-fill', 'armor', 8),
    ];
    const picks = adviseRelics(who('rin'), { pool }).map(({ pick }) => pick?.item.id);
    expect(picks.slice(0, 2)).toEqual(['weapon-unique', 'armor-fill']);
  });

  it.each(['tiphera', 'nia', 'mika', 'cassius', 'narja', 'rei', 'blazebell'])(
    'offers a complete legal set for %s in a chosen world and All Chaos worlds',
    (id) => {
      for (const chaos of ['chaos_10', 'all']) {
        const advice = adviseRelics(who(id), { chaos });
        const picks = advice.flatMap(({ pick }) => pick ? [pick.item] : []);
        expect(picks).toHaveLength(3);
        expect(picks.filter((item) => item.obtain?.exclusiveDropGroup === 'deep-trauma').length).toBeLessThanOrEqual(1);
      }
    },
  );

  it('groups Kentris and all six Senectus uniques in the imported data', () => {
    const grouped = relicData.items.filter((item) => item.obtain?.exclusiveDropGroup === 'deep-trauma');
    const kentris = grouped.find((item) => item.id === 'eq_p_var_006')!;
    expect(kentris.obtain).toEqual(grouped.find((item) => item.id === 'eq_pub_038')!.obtain);
    expect(kentris.obtain?.monsterDrops).toEqual(['Senectus']);
    expect(grouped.map(({ id }) => id).sort()).toEqual([
      'eq_p_var_006', 'eq_pub_038', 'eq_pub_039', 'eq_pub_040', 'eq_pub_041', 'eq_pub_042', 'eq_pub_043',
    ]);
  });
});
