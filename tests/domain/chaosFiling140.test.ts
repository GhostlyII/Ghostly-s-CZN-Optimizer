import { beforeEach, describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache, isInGamePick, relicPool, round1, type AdvisorCharacter, type SlotAdvice } from '@/domain/relics/advisor';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { relicData, isGeneralRelic, CHAOS_WORLDS, NEWEST_CHAOS, chaosWorldNumber } from '@/domain/relics/relics';
import { bundledGameData } from '@/domain/gameData';

// 5.0.140: relics are filed by their Chaos season (the 11 Arena pieces belong to chaos_07); "All Chaos worlds" is the best single world per character.
const gd = bundledGameData();
const who = (id: string): AdvisorCharacter => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id), null, false)!;
const ids = Object.keys(allCharacterPlay()).sort();
const arena = relicData.items.filter((i) => /^eq_arena_\d{3}$/.test(i.id)); // not the Sortie eq_arena_ca_ pieces
const piecesOf = (slots: SlotAdvice[]) => slots.flatMap((s) => [s.pick, ...s.alternatives, ...s.situational, ...s.held]).filter((v) => !!v).map((v) => v!.item);
const worldOk = (item: { id: string; chaosWorlds?: string[] }, world: string) => isGeneralRelic(item as never) || (item.chaosWorlds ?? []).includes(world);

beforeEach(() => clearRelicAdvisorCache());

describe('Arena pieces are filed under chaos_07', () => {
  it('the 11 pieces eq_arena_001-011 have chaosWorlds [chaos_07], are not General, and are only in that world\'s pool', () => {
    expect(arena.map((i) => i.id).sort()).toEqual(Array.from({ length: 11 }, (_, n) => `eq_arena_${String(n + 1).padStart(3, '0')}`));
    for (const a of arena) {
      expect(a.chaosWorlds, a.id).toEqual(['chaos_07']);
      expect(isGeneralRelic(a), a.id).toBe(false);
      for (const w of CHAOS_WORLDS) expect(relicPool(w).some((i) => i.id === a.id), `${a.id} in ${w}`).toBe(w === 'chaos_07');
    }
  });

  it('the General pieces: 2026-12-12 rules: the 10 no world lists (6 Akcalion + 4 variant uniques; the event piece is no longer listed) plus the 35 shop pieces found in every Chaos world (the 3 prologue pieces are listed again, the owner 2026-12-12)', () => {
    const general = relicData.items.filter(isGeneralRelic);
    const unlisted = general.filter((i) => !(i.chaosWorlds ?? []).length);
    expect(unlisted).toHaveLength(10);
    expect(general.filter((i) => (i.chaosWorlds ?? []).length)).toHaveLength(35);
    expect(general).toHaveLength(45);
    expect(unlisted.filter((i) => i.id.startsWith('eq_pub_'))).toHaveLength(6);
    expect(unlisted.filter((i) => i.id.startsWith('eq_p_var_'))).toHaveLength(4);
    expect(unlisted.filter((i) => i.id.startsWith('eq_event_'))).toHaveLength(0); // the event piece (Key to the Twisted Dream) is no longer a listed General piece
  });
});

describe('default pool (newest world)', () => {
  it('no character gets an Arena piece anywhere, and every piece is the newest world\'s or General', () => {
    for (const id of ids) {
      for (const item of piecesOf(adviseRelics(who(id), {}))) {
        expect(item.id.startsWith('eq_arena_'), `${id} ${item.id}`).toBe(false);
        expect(worldOk(item, NEWEST_CHAOS!), `${id} ${item.id}`).toBe(true);
      }
    }
  });
});

describe('All Chaos worlds: the best single world', () => {
  it('every slot carries the same world and no piece comes from a second world', () => {
    for (const id of ids) {
      const slots = adviseRelics(who(id), { chaos: 'all' });
      const world = slots[0].world!;
      expect(CHAOS_WORLDS, id).toContain(world);
      for (const s of slots) expect(s.world, `${id} ${s.slot}`).toBe(world);
      for (const item of piecesOf(slots)) expect(worldOk(item, world), `${id} ${item.id} in ${world}`).toBe(true);
    }
  });

  it('per-world advice and explicit pools never carry a world', () => {
    const c = who(ids[0]);
    for (const s of adviseRelics(c, { chaos: 'chaos_07' })) expect(s.world).toBeUndefined();
    for (const s of adviseRelics(c, { pool: relicPool('all') })) expect(s.world).toBeUndefined();
  });

  it('the chosen world wins by (1) higher gain sum as shown, then (2) most regular picks, (3) most in-game picks, (4) newer world', () => {
    const score = (c: AdvisorCharacter, slots: SlotAdvice[]) => {
      const regular = slots.filter((s) => s.pick && !s.pick.fallback);
      // 2026-12-12: damage first (gain sum); regular count, then in-game picks, only break a tie.
      return { n: regular.length, pinned: regular.filter((s) => isInGamePick(c.id, s.slot, s.pick!.item.id)).length, sum: round1(regular.reduce((t, s) => t + (s.estimateGain ?? s.pick!.gain?.gain ?? 0), 0)) };
    };
    for (const id of ids) {
      const c = who(id);
      const chosen = adviseRelics(c, { chaos: 'all' })[0].world!;
      const mine = score(c, adviseRelics(c, { pool: relicPool(chosen) }));
      for (const w of CHAOS_WORLDS.filter((x) => x !== chosen)) {
        const other = score(c, adviseRelics(c, { pool: relicPool(w) }));
        const newer = chaosWorldNumber(chosen) > chaosWorldNumber(w);
        const ok = mine.sum > other.sum || (mine.sum === other.sum && (mine.n > other.n || (mine.n === other.n && (mine.pinned > other.pinned || (mine.pinned === other.pinned && newer)))));
        expect(ok, `${id}: ${chosen} (${mine.n}, ${mine.pinned}, ${mine.sum}) vs ${w} (${other.n}, ${other.pinned}, ${other.sum})`).toBe(true);
      }
    }
  });
});
