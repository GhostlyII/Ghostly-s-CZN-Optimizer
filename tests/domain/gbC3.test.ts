import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { attributionOf, teamOptions, teamSourceLines, teamsFor } from '@/domain/teams/recommend';

const gd = bundledGameData();
const all = new Set(gd.characters.map((c) => c.id));
const flat = () => 50;

describe('GB-C3 teams: game first, community as credited alternatives', () => {
  it('carries the encounter fields of the five game parties through the schema and TeamDef', () => {
    const game = gd.teams.filter((t) => t.source === 'game-teams');
    expect(game).toHaveLength(5);
    for (const t of game) {
      expect(t.sourceRank).toBe(0);
      expect(t.recommendationId).toMatch(/^recommend_s\d+_/);
      expect(typeof t.bossId).toBe('string');
      expect(t.phase).toBeGreaterThan(0);
      expect(t.season).toBeGreaterThan(0);
    }
    for (const t of gd.teams.filter((x) => x.source !== 'game-teams')) expect(t.sourceRank).toBe(1);
    // game parties lead the list in teams.json too
    expect(gd.teams.slice(0, 5).every((t) => t.source === 'game-teams')).toBe(true);
  });

  it('names a game party by boss and phase, and a community party as an alternative with its credit', () => {
    const rita = attributionOf(gd, ['rossweisse', 'blazebell', 'rita']);
    expect(rita).toEqual({ game: [{ boss: 'Herald of Judgment', phase: 2 }], community: [] });
    expect(teamSourceLines(rita, 'game')).toEqual({ lead: 'Game recommendation · Herald of Judgment phase 2', credit: null });
    const community = attributionOf(gd, ['heidemarie', 'adelheid', 'cassius']);
    expect(community.game).toEqual([]);
    expect(teamSourceLines(community, 'sproot')).toEqual({ lead: 'Community alternative', credit: 'Credit: Sproot' });
    expect(teamSourceLines({ game: [], community: [] }, 'built').lead).toBe('Built from recommended roles');
  });

  it('shows a party that both the game and a community list name once, with both attributions', () => {
    const both = attributionOf(gd, ['arabella', 'olga', 'mika']);
    expect(both.game).toEqual([{ boss: 'Herald of Judgment', phase: 1 }]);
    expect(both.community).toContain('Sproot');
    expect(teamSourceLines(both, 'game').credit).toMatch(/^Also listed by .*Sproot/);
    const opts = teamOptions(gd, { weaknesses: ['all'], owned: all, value: flat, count: 5, noShared: false }, 'all');
    expect(opts.filter((o) => o.key === 'arabella+mika+olga' || [...o.members].sort().join('+') === 'arabella+mika+olga')).toHaveLength(1);
  });

  it("lists a character's game parties before the community's", () => {
    const teams = teamsFor(gd, 'rossweisse', all, flat, 8);
    const kinds = teams.map((t) => t.kind);
    const firstCommunity = kinds.findIndex((k) => k === 'sproot-own' || k === 'sproot' || k === 'prydwen');
    const lastGame = kinds.lastIndexOf('game');
    expect(lastGame).toBeGreaterThanOrEqual(0);
    expect(lastGame).toBeLessThan(firstCommunity);
  });
});
