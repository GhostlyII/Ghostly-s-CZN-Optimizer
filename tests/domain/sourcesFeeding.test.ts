import { describe, expect, it } from 'vitest';
import type { GameData } from '../../src/domain/gameData';
import { feedNote, sourceSite, sourcesFeeding } from '../../src/domain/teams/sourcesFeeding';

const team = (source: string, members: string[], pages: string[] = []) => ({ id: 't', name: null, tier: null, rank: null, members, source, pages });
const gd = (partnerRecs: Record<string, { source: string }[]>, teams: ReturnType<typeof team>[]) => ({ partnerRecs, teams }) as unknown as Pick<GameData, 'partnerRecs' | 'teams'>;

describe('sourcesFeeding', () => {
  it('matches source ids by site', () => {
    expect(sourceSite('prydwen-teams')).toBe('prydwen');
    expect(sourceSite('prydwen-character-pages')).toBe('prydwen');
    expect(sourceSite('sproot-sheet')).toBe('sproot');
    expect(sourceSite('czngg')).toBe('czngg');
  });
  it('lists a site for partner picks and for teams that include or are built for the character', () => {
    const g = gd({ a: [{ source: 'prydwen-character-pages' }] }, [team('sproot-teams', ['x', 'a']), team('sproot-teams', ['y'], ['a'])]);
    const f = sourcesFeeding(g, 'a');
    expect(f.find((x) => x.site === 'prydwen')).toMatchObject({ partners: true, teams: false });
    expect(f.find((x) => x.site === 'sproot')).toMatchObject({ partners: false, teams: true });
    expect(feedNote(f[0]!)).toBe('partner picks');
  });
  it('lists nothing when only game teams or other characters are involved', () => {
    const g = gd({ b: [{ source: 'sproot-sheet' }] }, [team('game-teams', ['a']), team('prydwen-teams', ['b'])]);
    expect(sourcesFeeding(g, 'a')).toEqual([]);
  });
  it('words both feeds together', () => {
    expect(feedNote({ site: 'prydwen', partners: true, teams: true })).toBe('partner picks and teams');
  });
});
