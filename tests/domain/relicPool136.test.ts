import { beforeEach, describe, expect, it } from 'vitest';
import { adviseRelics, advisorCharacter, buildRoleOf, clearRelicAdvisorCache, judgeRelic, relicPicksByPiece, relicPool, resolveRelicChaos, type AdvisorCharacter } from '@/domain/relics/advisor';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { bundledGameData } from '@/domain/gameData';
import { CHAOS_WORLDS, coversEveryChaosWorld, CHAOS_WORLDS_NEWEST_FIRST, chaosWorldNumber, isGeneralRelic, isStoryRelic, LIVE_SEASON, NEWEST_CHAOS, relicData, relicSourceBadge, type RelicItem } from '@/domain/relics/relics';
import { SHARED_SETTING_KEYS } from '@/persistence/shared';
import { emptyAccount, zSettings } from '@/persistence/schema';
import gameTables from '@data/game/game-tables.json';

// 5.0.136 (the owner, 2026-11-30): Suggested relics use the chosen Chaos world + the General pieces, best piece wins.
const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const gd = bundledGameData();
const who = (id: string): AdvisorCharacter => advisorCharacter(id, recs[id]?.substats ?? null, buildRoleOf(gd, null, id))!;
const ids = (items: RelicItem[]) => items.map((i) => i.id);
const worldPieces = (w: string) => relicData.items.filter((i) => !i.sortieOnly && (i.chaosWorlds ?? []).includes(w));
const general = () => relicData.items.filter(isGeneralRelic);
const unknown = ['eq_p_var_001', 'eq_p_var_005', 'eq_p_var_010'];
const eligibleGeneral = () => general().filter((i) => !unknown.includes(i.id));

beforeEach(() => clearRelicAdvisorCache());

describe('General relics', () => {
  it('are not tied to a world, not Sortie and not tutorial pieces', () => {
    const g = general();
    expect(g.every((i) => !i.sortieOnly && !i.jointOnly && (!(i.chaosWorlds ?? []).length || coversEveryChaosWorld(i)) && i.source !== 'tutorial' && !i.id.startsWith('eq_story_'))).toBe(true);
    const noWorld = relicData.items.filter((i) => !i.sortieOnly && !i.jointOnly && !(i.chaosWorlds ?? []).length);
    // 5.0.144: a piece found in every Chaos world is General too
    const everyWorld = relicData.items.filter((i) => !i.sortieOnly && !i.jointOnly && coversEveryChaosWorld(i));
    expect(everyWorld.length).toBeGreaterThan(0);
    const tutorial = noWorld.filter((i) => i.source === 'tutorial');
    expect(tutorial).toHaveLength(5);
    const story = noWorld.filter(isStoryRelic);
    expect(story).toHaveLength(2);
    expect(g).toHaveLength(noWorld.length - tutorial.length - story.length + everyWorld.length);
    // the five tutorial pieces by id (a public piece may share a name, like Crimson Sword)
    for (const id of ['eq_tut_001', 'eq_tut_002', 'eq_tut_005', 'eq_tut_006', 'eq_tut_007']) expect(g.some((i) => i.id === id), id).toBe(false);
  });
});

describe('the suggestion pool', () => {
  it("'newest' = the newest world's pieces + General, no duplicates, and holds every piece new in the live season", () => {
    const pool = relicPool('newest');
    expect(new Set(ids(pool)).size).toBe(pool.length);
    expect(ids(pool).sort()).toEqual([...new Set(ids([...worldPieces(NEWEST_CHAOS!), ...eligibleGeneral()]))].sort());
    for (const i of relicData.items.filter((x) => x.newInSeason === LIVE_SEASON && !x.sortieOnly)) expect(ids(pool)).toContain(i.id);
  });

  it("'all' = every non-Sortie world piece + General", () => {
    const pool = relicPool('all');
    const expected = relicData.items.filter((i) => !i.sortieOnly && !unknown.includes(i.id) && ((i.chaosWorlds ?? []).length > 0 || isGeneralRelic(i)));
    expect(ids(pool).sort()).toEqual(ids(expected).sort());
    expect(pool.some((i) => i.sortieOnly || i.source === 'tutorial')).toBe(false);
  });

  it.each([...CHAOS_WORLDS, 'all'])('screens sources before picking for %s', (chaos) => {
    const pool = ids(relicPool(chaos));
    expect(pool).toContain('eq_p_var_006');
    for (const id of unknown) expect(pool).not.toContain(id);
    expect(pool.some((id) => id.startsWith('eq_tut_') || id.startsWith('eq_story_') || id === 'eq_event_1055_01')).toBe(false);
    for (const slot of adviseRelics(who('yuki'), { chaos })) {
      expect(slot.pick).toBeTruthy();
      for (const v of [slot.pick!, ...slot.alternatives, ...slot.situational]) {
        expect(pool).toContain(v.item.id);
      }
    }
  });

  it('replaces the former Claws pick with the best eligible weapon', () => {
    const c = who('yuki');
    const before = [...new Set([...worldPieces(NEWEST_CHAOS!), ...general()])];
    const weapon = (pool?: RelicItem[]) => adviseRelics(c, { chaos: 'newest', pool }).find((s) => s.slot === 'weapon')!.pick!.item.id;
    expect(weapon(before)).toBe('eq_p_var_001');
    expect(weapon()).toBe(weapon(before.filter((i) => !unknown.includes(i.id))));
    expect(unknown).not.toContain(weapon());
  });

  it('the worlds list newest first', () => {
    expect(CHAOS_WORLDS_NEWEST_FIRST[0]).toBe(NEWEST_CHAOS);
    const nums = CHAOS_WORLDS_NEWEST_FIRST.map(chaosWorldNumber);
    for (let i = 1; i < nums.length; i++) expect(nums[i]).toBeLessThan(nums[i - 1]);
    expect([...CHAOS_WORLDS_NEWEST_FIRST].sort()).toEqual([...CHAOS_WORLDS].sort());
  });

  it('resolveRelicChaos falls back to the newest world', () => {
    for (const v of [undefined, null, 'newest', 'chaos_99']) expect(resolveRelicChaos(v)).toBe(NEWEST_CHAOS);
    expect(resolveRelicChaos('chaos_03')).toBe('chaos_03');
    expect(resolveRelicChaos('all')).toBe('all');
  });

  it('the source badge says General, the chosen world, or the newest world with +N under All', () => {
    const g = eligibleGeneral()[0];
    expect(relicSourceBadge(g, 'all').text).toBe('General');
    const multi = relicData.items.find((i) => (i.chaosWorlds ?? []).length > 1)!;
    const all = relicSourceBadge(multi, 'all');
    expect(all.text).toMatch(/ \+\d+$/);
    expect(all.title).toMatch(/^Found in: /);
    expect(relicSourceBadge(multi, multi.chaosWorlds![0]).text).not.toMatch(/\+\d+$/);
  });
});

describe('ranking: best piece wins, a tie goes to the newer world', () => {
  const base = relicData.items.find((i) => i.id === 'eq_ds05_003')!; // Phantom Dagger, a weapon that fits Rossweisse
  const clone = (id: string, worlds: string[]): RelicItem => ({ ...base, id, chaosWorlds: worlds, newInSeason: null });
  const weapon = (pool: RelicItem[]) => adviseRelics(who('rossweisse'), { pool }).find((s) => s.slot === 'weapon')!;
  it('a newer world goes first, General last, on identical pieces', () => {
    const a = weapon([clone('g', []), clone('w10', ['chaos_10'])]);
    expect(a.pick?.item.id).toBe('w10');
    expect(a.alternatives.map((v) => v.item.id)).toEqual(['g']);
    const b = weapon([clone('g', []), clone('w02', ['chaos_02']), clone('w09', ['chaos_09'])]);
    expect([b.pick?.item.id, ...b.alternatives.map((v) => v.item.id)]).toEqual(['w09', 'w02', 'g']);
  });
});

describe('best piece wins over a newer world', () => {
  it('a General piece that fits better outranks a chaos_10 piece that does not', () => {
    const fits = relicData.items.find((i) => i.id === 'eq_ds05_003')!; // Phantom Dagger: fits Rossweisse
    const poor = relicData.items.find((i) => i.slot === 'weapon' && i.id !== fits.id && judgeRelic(i, who('rossweisse')).fit !== 'fits')!;
    expect(judgeRelic(poor, who('rossweisse')).fit).not.toBe('fits');
    const generalFit: RelicItem = { ...fits, id: 'gen-fit', chaosWorlds: [], newInSeason: null };
    const newPoor: RelicItem = { ...poor, id: 'new-poor', chaosWorlds: ['chaos_10'] };
    const slot = adviseRelics(who('rossweisse'), { pool: [newPoor, generalFit] }).find((s) => s.slot === 'weapon')!;
    expect(slot.pick?.item.id).toBe('gen-fit');
  });
});

describe('picks come from the chosen pool', () => {
  it("every pick is in the pool for 'newest', an older world and 'all'; some character gets a General pick under 'newest'", () => {
    let generalPick = false;
    for (const choice of ['newest', 'chaos_03', 'all']) {
      const pool = new Set(ids(relicPool(choice)));
      for (const id of Object.keys(allCharacterPlay())) {
        const c = advisorCharacter(id, recs[id]?.substats ?? null, buildRoleOf(gd, null, id));
        if (!c) continue;
        for (const s of adviseRelics(c, { chaos: choice })) {
          if (!s.pick) continue;
          expect(pool.has(s.pick.item.id), `${choice} ${id} ${s.slot}`).toBe(true);
          if (choice === 'newest' && isGeneralRelic(s.pick.item)) generalPick = true;
        }
      }
    }
    expect(generalPick).toBe(true);
    for (const id of relicPicksByPiece((cid) => recs[cid]?.substats ?? null, { chaos: 'chaos_03' }).keys()) expect(ids(relicPool('chaos_03'))).toContain(id);
  });

  it('the verdict cache gives equal results and can be cleared', () => {
    const first = adviseRelics(who('rossweisse'));
    const second = adviseRelics(who('rossweisse'));
    expect(second).toEqual(first);
    expect(second[0].pick).toBe(first[0].pick); // the same shared verdict
    clearRelicAdvisorCache();
    const third = adviseRelics(who('rossweisse'));
    expect(third).toEqual(first);
    expect(third[0].pick).not.toBe(first[0].pick);
  });
});

describe('the shared setting', () => {
  it('the schema accepts relicChaos and every profile shares it', () => {
    expect(zSettings.safeParse({ ...emptyAccount().settings, relicChaos: 'all' }).success).toBe(true);
    expect(zSettings.safeParse({ ...emptyAccount().settings, relicChaos: 'x'.repeat(41) }).success).toBe(false);
    expect(SHARED_SETTING_KEYS).toContain('relicChaos');
  });
});
