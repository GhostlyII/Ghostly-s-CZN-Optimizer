import { describe, expect, it } from 'vitest';
import { relicPool } from '@/domain/relics/advisor';
import { filterRelics, isGeneralRelic, isRelicListed, monstersFor, relicData } from '@/domain/relics/relics';

const item = (id: string) => relicData.items.find((relic) => relic.id === id)!;
const chaos = { hideSortie: true, hideJoint: true };

describe('relic catalog scopes', () => {
  it('keeps tutorial and story equipment out of the catalog and suggestions', () => {
    const excluded = relicData.items.filter((relic) => !isRelicListed(relic));
    expect(excluded.map((relic) => relic.id).sort()).toEqual([
      'eq_event_1055_01', 'eq_story_05_01',
      'eq_tut_001', 'eq_tut_002', 'eq_tut_005', 'eq_tut_006', 'eq_tut_007',
    ]);
    expect(filterRelics(relicData.items, chaos)).toHaveLength(249);
    expect(relicPool('all').some((relic) => excluded.includes(relic))).toBe(false);
    expect(filterRelics(relicData.items, { ...chaos, text: 'Crimson Sword', searchPausesFilters: true })
      .map((relic) => relic.id)).toEqual(['eq_pub_008']);
    expect(filterRelics(relicData.items, { ...chaos, text: item('eq_event_1055_01').name, searchPausesFilters: true })).toEqual([]);
    // Older premade Save Data still contains prologue gear and can resolve its item by ID.
    expect(relicData.saveData.some((save) => save.relics.some((relic) => relic.id === 'eq_pub_015'))).toBe(true);
    expect(item('eq_pub_015').name).toBe('Gladiator’s Helmet');
  });

  it.each(['001', '005', '010'])('keeps the unknown base variant %s searchable separately from Sortie', (suffix) => {
    const base = item('eq_p_var_' + suffix);
    const sortie = item('eq_p_var_ca_' + suffix);
    const search = { text: base.name, searchPausesFilters: true };
    expect(filterRelics(relicData.items, { ...chaos, ...search })).toEqual([base]);
    expect(sortie.sortieOnly).toBe(true);
    expect(relicPool('all')).not.toContain(sortie);
  });

  it('keeps General in General and All Chaos worlds', () => {
    const general = item('eq_pub_001');
    const wings = item('eq_p_dll_005');
    expect(isGeneralRelic(general)).toBe(true);
    expect(filterRelics([general, wings], { ...chaos, world: 'chaos_10' })).toEqual([wings]);
    expect(filterRelics([general, wings], { ...chaos, world: 'general' })).toEqual([general]);
    expect(filterRelics([general, wings], { ...chaos, world: 'all' })).toEqual([general, wings]);
  });

  it('pauses world, season and slot filters while retaining the selected tab', () => {
    const base = item('eq_ds05_002');
    const sortie = relicData.items.find((relic) => relic.sortieOnly)!;
    const joint = relicData.items.find((relic) => relic.jointOnly)!;
    const variants = [base, sortie, joint].map((relic) => ({ ...relic, name: 'Shared search phrase' }));
    const search = { text: 'shared search phrase', searchPausesFilters: true, slot: 'accessory' as const,
      world: 'chaos_01', newInSeason: 'missing-season' };
    expect(filterRelics(variants, { ...search, ...chaos })).toEqual([variants[0]]);
    expect(filterRelics(variants, { ...search, onlySortie: true, hideJoint: true })).toEqual([variants[1]]);
    expect(filterRelics(variants, { ...search, onlyJoint: true })).toEqual([variants[2]]);
    expect(filterRelics(variants, { ...search, ...chaos, text: '' })).toEqual([]);
  });
});

describe('relic acquisition data', () => {
  it('keeps the world list in sync and distinguishes the Delang, encounter, and battle paths', () => {
    for (const relic of relicData.items) expect(relic.obtain?.worlds, relic.id).toEqual(relic.chaosWorlds);
    expect(item('eq_pub_002').obtain).toMatchObject({ delangShop: true, monsterDrops: expect.arrayContaining(['Abyssal Bug']) });
    expect(item('eq_chr_023').obtain).toEqual({
      encounterTypes: [], delangShop: false, worlds: ['chaos_01', 'chaos_08'], monsterDrops: [], monsterDropsByWorld: {},
    });
    expect(item('eq_g05_002').obtain).toEqual({
      encounterTypes: ['VIDEO'], delangShop: false, worlds: ['chaos_10'], monsterDrops: [], monsterDropsByWorld: {},
    });
  });

  it('includes normal battle and Fusion Mode routes from the game pools', () => {
    expect(item('eq_p_dll_005').obtain?.monsterDrops).toContain('Triniel');
    expect(item('eq_p_nih_004').obtain?.monsterDrops).toContain('Beginning of Desire');
    expect(item('eq_p_nih_004').obtain?.monsterDrops).not.toContain('Wailing Prodigal');
    expect(item('eq_ds02_002').obtain?.monsterDrops).toContain('Golden Mane');
    expect(item('eq_ds02_002').obtain?.monsterDrops).not.toContain('Kentris');
    expect(item('eq_ds03_005').obtain?.monsterDrops).not.toContain('Automata Golem');
    expect(item('eq_dll_007').obtain).toEqual({
      encounterTypes: ['NORMAL'], delangShop: true, worlds: ['chaos_05'],
      monsterDrops: ['Automata Cavalry', 'Beam Shooter', 'Dominion', 'Slaughter'],
      monsterDropsByWorld: { chaos_05: ['Automata Cavalry', 'Beam Shooter', 'Dominion', 'Slaughter'] },
    });
    expect(item('eq_p_inv_001').obtain).toMatchObject({
      encounterTypes: ['VIDEO'], delangShop: false, worlds: ['chaos_02', 'chaos_09'],
      monsterDrops: expect.arrayContaining(['Formica']),
    });
    expect(item('eq_pub_038').obtain?.monsterDrops).toEqual(['Senectus']);
  });

  it('restricts monster drops to reachable pools in each Chaos world', () => {
    const wings = item('eq_p_dll_005');
    expect(monstersFor(wings, 'chaos_10')).toContain('Triniel');
    expect(monstersFor(wings, 'chaos_08')).not.toContain('Triniel');
    expect(monstersFor(wings, null)).toContain('Triniel');

    const runeCode = item('eq_dll_007');
    expect(monstersFor(runeCode, 'chaos_05')).toEqual(['Automata Cavalry', 'Beam Shooter', 'Dominion', 'Slaughter']);
    expect(monstersFor(runeCode, 'chaos_04')).toEqual([]);
    expect(Object.keys(runeCode.obtain!.monsterDropsByWorld!)).toEqual(['chaos_05']);

    const twinSwords = item('eq_p_inv_001');
    expect(monstersFor(twinSwords, 'chaos_02')).toEqual(['Formica']);
    expect(monstersFor(twinSwords, 'chaos_09')).toEqual(['Aavarck', 'Anis', 'Formica']);

    const akcalion = item('eq_pub_038');
    expect(monstersFor(akcalion, null)).toEqual(['Senectus']);
    expect(monstersFor(akcalion, 'chaos_10')).toEqual([]);
    expect(monstersFor({ ...akcalion, obtain: undefined }, null)).toEqual([]);
  });

  it('records Core of Chimework and the Adelheid event as story-only acquisitions', () => {
    expect(item('eq_story_05_01').obtain).toEqual({
      encounterTypes: ['STORY'], delangShop: false, worlds: [], monsterDrops: [], monsterDropsByWorld: {},
    });
    expect(item('eq_event_1055_01').obtain).toEqual({
      encounterTypes: ['EVENT_STORY'], delangShop: false, worlds: [], monsterDrops: [], monsterDropsByWorld: {},
    });
  });
});
