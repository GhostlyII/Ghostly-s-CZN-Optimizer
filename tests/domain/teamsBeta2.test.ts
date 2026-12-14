import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { applyInclude, recommendTeams, teamOptions, teamsFor, teamsForByAttribute, type TeamQuery } from '@/domain/teams/recommend';
import { fsoGroups, liveFsoGroup, missingIncluded, nextTeamFor, repeatedMembers, suggestFso, suggestRift, TEAM_SIZE } from '@/domain/teams/modes';

const gd = bundledGameData();
const owned = new Set(gd.characters.map((c) => c.id));
const q = (over: Partial<TeamQuery> = {}): TeamQuery => ({ weaknesses: ['void'], owned, value: () => 0, count: 3, noShared: false, ...over });
const sig = (ts: ({ key: string; members: string[]; score: number } | null)[]) => ts.map((t) => (t ? `${t.key}:${t.members.join()}:${t.score}` : '-'));
const live = liveFsoGroup(fsoGroups())!;

describe('Include characters (B1)', () => {
  it('with no include, default picks are exactly the same (undefined, empty, empty keep)', () => {
    const base = sig(teamOptions(gd, q(), 'void'));
    expect(sig(teamOptions(gd, q({ include: [] }), 'void'))).toEqual(base);
    expect(sig(recommendTeams(gd, q({ count: 3 })).rows.flat())).toEqual(sig(recommendTeams(gd, q({ count: 3, include: [] })).rows.flat()));
    const plain = sig(suggestFso(gd, { owned }, live.bosses));
    expect(sig(suggestFso(gd, { owned, include: [], keep: live.bosses.map(() => []) }, live.bosses))).toEqual(plain);
    expect(sig(suggestRift(gd, { owned, include: [] }))).toEqual(sig(suggestRift(gd, { owned })));
  });

  it('every team of a column contains the included characters when such teams exist', () => {
    const inc = ['tiphera'];
    const opts = teamOptions(gd, q({ include: inc }), 'void');
    expect(opts.length).toBeGreaterThan(0);
    expect(opts.every((o) => o.members.includes('tiphera'))).toBe(true);
    const two = teamOptions(gd, q({ include: ['tiphera', 'orlea'] }), 'order');
    expect(two.length).toBeGreaterThan(0);
    expect(two.every((o) => o.members.includes('tiphera') && o.members.includes('orlea'))).toBe(true);
    const r = recommendTeams(gd, q({ include: inc, count: 3 }));
    expect(r.rows.flat().filter(Boolean).every((t) => t!.members.includes('tiphera'))).toBe(true);
  });

  it('a team that cannot contain them is dropped; with none left the closest (most of them) stay', () => {
    const fake = [{ members: ['a', 'b', 'c'] }, { members: ['a', 'x', 'y'] }, { members: ['p', 'q', 'r'] }];
    expect(applyInclude(fake, ['a', 'b'])).toEqual([fake[0]]);
    expect(applyInclude(fake, ['a', 'z'])).toEqual([fake[0], fake[1]]);
    expect(applyInclude(fake, ['z'])).toEqual([]);
    expect(applyInclude(fake, [])).toBe(fake);
  });

  it('Find best teams for: teams carry the character and the included one', () => {
    const ts = teamsFor(gd, 'nine', owned, () => 0, 8, ['tiphera']);
    expect(ts.length).toBeGreaterThan(0);
    expect(ts.every((t) => t.members.includes('nine') && t.members.includes('tiphera'))).toBe(true);
    const groups = teamsForByAttribute(gd, 'nine', owned, () => 0, null, 2, ['tiphera']);
    expect(groups.flatMap((g) => g.teams).every((t) => t.members.includes('tiphera'))).toBe(true);
  });

  it('Full-Scale Offensive: each included character is in one team, nobody twice', () => {
    const inc = ['tiphera', 'orlea'];
    const row = suggestFso(gd, { owned, include: inc }, live.bosses);
    expect(missingIncluded(row, inc)).toEqual([]);
    expect(repeatedMembers(row.map((t) => t?.members ?? []))).toEqual([]);
    expect(row.every((t) => (t?.members.length ?? 0) <= TEAM_SIZE)).toBe(true);
  });
});

describe('Show more teams (B2) uses the same ranking', () => {
  it('the next 4 teams are the next best, none repeated', () => {
    const first = recommendTeams(gd, q({ count: 3 })).rows.map((r) => r[0]!);
    const more = recommendTeams(gd, q({ count: 7, locked: first.map((t) => [t]) })).rows.slice(3).map((r) => r[0]);
    expect(more.filter(Boolean)).toHaveLength(4);
    const keys = [...first, ...more].map((t) => t!.key);
    expect(new Set(keys).size).toBe(7);
  });
});

describe('Fill and Suggest new team (B3)', () => {
  it('Fill keeps the characters placed and builds the team around them', () => {
    const keep = [['tiphera'], [], []];
    const row = suggestFso(gd, { owned, keep }, live.bosses, new Set(['tiphera']));
    expect(row[0]?.members).toContain('tiphera');
    expect(repeatedMembers(row.map((t) => t?.members ?? []))).toEqual([]);
    // A full team is left alone.
    const full = suggestFso(gd, { owned, keep: [['nine', 'tiphera', 'orlea'], [], []] }, live.bosses, new Set(['nine', 'tiphera', 'orlea']));
    expect(full[0]).toBeNull();
  });

  it('each press gives the next best team, keeps locked slots, never reuses another team\'s characters, and wraps', () => {
    const others = new Set<string>();
    let current: (string | null)[] = ['tiphera', null, null];
    const locked = [true, false, false];
    let cursor = 0;
    const seen: string[] = [];
    let wrapped = false;
    for (let i = 0; i < 400 && !wrapped; i++) {
      const res = nextTeamFor(gd, { owned }, 'void', current, locked, others, cursor);
      expect(res).not.toBeNull();
      expect(res!.slots[0]).toBe('tiphera');
      seen.push(res!.slots.join());
      wrapped = res!.wrapped;
      cursor = res!.next;
      current = res!.slots;
    }
    expect(seen.length).toBeGreaterThan(2);
    expect(new Set(seen.slice(0, -1)).size).toBe(seen.length - 1);
    expect(wrapped).toBe(true);
    // Only the press that returns to the best team is "wrapped"; the next one is not.
    const after = nextTeamFor(gd, { owned }, 'void', current, locked, others, cursor)!;
    expect(after.wrapped).toBe(false);
    // Characters of other teams are never used.
    const taken = new Set(seen[0].split(',').slice(1));
    const again = nextTeamFor(gd, { owned }, 'void', ['tiphera', null, null], locked, taken, 0)!;
    expect(again.slots.some((id, i) => i > 0 && id && taken.has(id))).toBe(false);
  });
});
