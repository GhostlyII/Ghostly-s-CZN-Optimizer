import { describe, expect, it } from 'vitest';
import { CHAOS_WORLDS, isGeneralRelic, relicData } from '@/domain/relics/relics';

describe('imported Chaos relic availability', () => {
  it.each([
    ['Gastronomicon', 'eq_pub_002', [1, 2, 3, 4, 5, 6, 7, 8, 10]],
    ['Lead-Colored Holy Water', 'eq_p_dll_007', [4, 5, 8]],
    ['Wings of Light', 'eq_p_dll_005', [4, 5, 8, 10]],
    ['Dance of the Night Butterflies', 'eq_p_inv_006', [2, 9]],
    ['Rune Code', 'eq_dll_007', [5]],
    ['Dice of Discord', 'eq_chr_023', [1, 8]],
  ] as const)('%s is available in the expected worlds', (_name, id, worlds) => {
    const relic = relicData.items.find((item) => item.id === id)!;
    expect(relic.chaosWorlds).toEqual(worlds.map((world) => `chaos_${String(world).padStart(2, '0')}`));
    expect(isGeneralRelic(relic)).toBe(false);
  });

  it('has 45 General relics and includes the three prologue drops', () => {
    expect(relicData.items.filter(isGeneralRelic)).toHaveLength(45);
    for (const id of ['eq_pub_015', 'eq_pub_016', 'eq_pub_017']) {
      const relic = relicData.items.find((item) => item.id === id)!;
      expect(relic.chaosWorlds).toEqual([...CHAOS_WORLDS].sort());
      expect(isGeneralRelic(relic)).toBe(true);
      expect(relic.obtain).toMatchObject({ encounterTypes: ['NORMAL'], delangShop: true, monsterDrops: expect.arrayContaining(['Abyssal Bug']) });
    }
  });
});
