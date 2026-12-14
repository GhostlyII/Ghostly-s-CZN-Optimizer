import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { ATTRIBUTE_IDS } from '@/domain/types';
import { emptyAccount, parseAccount } from '@/persistence/schema';
import {
  MAX_SAVED_PER_BOSS,
  bossData,
  bossEntries,
  bossSeasons,
  type BossFight,
  chaosWorldName,
  entryLabel,
  filterBossEntries,
  gameIdToCharacter,
  liveSeasonNumber,
  phaseSummary,
  removeBossTeam,
  saveBossTeam,
} from '@/domain/teams/bosses';

const gd = bundledGameData();
const entries = bossEntries();

describe('boss data from the rip', () => {
  it('has the counts the research note records', () => {
    // 26 models in the tables; 3000292 is Judas's second form and is folded into Judas (2026-11-29).
    // 2026-12-01: + Shavrakhar (3000534) and Waltraute (3000535) = 27.
    expect(bossData.bosses).toHaveLength(27);
    // 2026-12-01: + 4 encounters, all Shavrakhar's (ranking stages 5000035/36 and Hunt stages 5000037/38) = 63.
    expect(bossData.encounters).toHaveLength(63);
    expect(bossData.counts.chaosCollection).toBe(29); // 2026-12-01: + Waltraute's Chaos book entry (chaos_10_boss_04)
    expect(bossData.bosses.filter((b) => b.collectionIds.length)).toHaveLength(20); // 2026-12-01: + Waltraute (the collection boss)
    expect(bossData.penalties).toHaveLength(15);
  });

  it('only ever carries known attributes, and a boss with no data stays unknown', () => {
    for (const f of bossData.encounters) for (const a of f.attributes) expect(ATTRIBUTE_IDS).toContain(a);
    // Model 3000292 has no English name in the rip, but it is Judas's second form (the owner, 2026-11-29): folded into Judas, never a nameless boss.
    expect(bossData.bosses.find((b) => b.id === '3000292')).toBeUndefined();
    const judas = bossData.bosses.find((b) => b.id === '3000291')!;
    expect(judas.name).toBe('Judas');
    expect(judas.forms).toEqual([{ id: '3000292', label: 'second form', picture: 'bosses/3000292.webp' }]);
    const second = entries.find((e) => e.bossId === '3000291')!;
    expect(second).toMatchObject({ name: 'Judas', named: true, form: 'second form', mode: 'sortie', season: 3, picture: 'bosses/3000292.webp' });
    expect(bossData.bosses.every((b) => b.name)).toBe(true);
    // Golden Mane 3000416 borrows its Chaos stage's name key and says so.
    expect(bossData.bosses.find((b) => b.id === '3000416')!.nameFrom).toMatch(/inferred/);
  });

  it('has a face picture file for every boss that lists one', () => {
    for (const b of bossData.bosses) {
      expect(b.picture).toMatch(/^bosses\/\d+\.webp$/);
      expect(existsSync(resolve(__dirname, '../../public/game', b.picture!))).toBe(true);
    }
  });

  it('reads the attribute per fight from the game, with phases', () => {
    const herald = entries.find((e) => e.name === 'Herald of Judgment')!;
    expect(herald.mode).toBe('chaos');
    expect(herald.season).toBe(5);
    expect(herald.attributes).toEqual(['instinct', 'justice']);
    expect(herald.phases.map((p) => p.phase)).toEqual([1, 2]);
    const kentris = entries.find((e) => e.name === 'Kentris')!;
    expect(kentris.attributes).toEqual(['passion']);
    expect(kentris.season).toBe(1);
    // The same boss differs by season and mode: Suppressed Servant.
    const servants = entries.filter((e) => e.name === 'Suppressed Servant');
    expect(servants.length).toBeGreaterThan(3);
    expect(new Set(servants.map((s) => s.attributes.join())).size).toBeGreaterThan(2);
  });

  it('keeps mechanic text from the game and labels borrowed text for Sortie', () => {
    const herald = entries.find((e) => e.name === 'Herald of Judgment')!;
    expect(herald.mechanics.some((m) => /Iniquity/.test(m.text))).toBe(true);
    const sortie = entries.find((e) => e.mode === 'sortie' && e.name === 'Aavarck')!;
    expect(sortie.mechanics).toHaveLength(0);
    expect(sortie.relatedMechanics.length).toBeGreaterThan(0);
    expect(sortie.relatedMechanics[0].label).toMatch(/^Chaos: /);
  });

  it("maps the game's own recommended Herald teams onto app characters", () => {
    const herald = entries.find((e) => e.name === 'Herald of Judgment')!;
    // The game's recommend_s05_01_hunt teams: three. The s05_02 teams belong to Shavrakhar (hunt table disaster_s05_hunt_02).
    expect(herald.recommendedTeams).toHaveLength(3);
    for (const t of herald.recommendedTeams) {
      expect(t.members).toHaveLength(3);
      for (const m of t.members) expect(gameIdToCharacter(m, gd.assets.characters)).not.toBeNull();
    }
    expect(herald.recommendedTeams[0].members.map((m) => gameIdToCharacter(m, gd.assets.characters))).toEqual(['arabella', 'olga', 'mika']);
    // Only the Herald and Shavrakhar have game teams.
    expect(entries.filter((e) => e.recommendedTeams.length).map((e) => e.name).sort()).toEqual(['Herald of Judgment', 'Shavrakhar']);
  });

  it("gives Shavrakhar its own two recommended teams through the game's hunt table, and marks every hunt stage as hunt", () => {
    const shav = entries.find((e) => e.name === 'Shavrakhar' && e.mode === 'chaos' && e.season === 5)!;
    expect(shav.recommendedTeams.map((t) => [t.id, t.phase, t.bossId])).toEqual([['recommend_s05_02_hunt_1_01', 1, '3000534'], ['recommend_s05_02_hunt_2_01', 2, '3000534']]);
    expect(shav.recommendedTeams[1].members.map((m) => gameIdToCharacter(m, gd.assets.characters))).toEqual(['rossweisse', 'blazebell', 'dahlia']);
    expect(bossData.encounters.filter((f) => f.role === 'hunt').map((f) => f.id)).toEqual(['5000031', '5000032', '5000037', '5000038']);
  });
});

describe('boss entries and the picker order', () => {
  it('puts the live season first, then newer seasons; Chaos before Sortie within a season', () => {
    expect(liveSeasonNumber()).toBe(5);
    expect(entries[0].season).toBe(5);
    const seasons = entries.map((e) => e.season);
    expect(seasons).toEqual([...seasons].sort((a, b) => b - a));
    const s5 = entries.filter((e) => e.season === 5).map((e) => e.mode);
    expect(s5.indexOf('sortie')).toBeGreaterThan(s5.lastIndexOf('chaos'));
    // With another live season, that season comes first.
    expect(bossEntries(bossData, 2)[0].season).toBe(2);
    expect(bossSeasons(entries)).toEqual([5, 4, 3, 2, 1]);
  });

  it('never lists test fights and gives every entry its fights', () => {
    for (const e of entries) {
      expect(e.fights.length).toBeGreaterThan(0);
      expect(e.fights.every((f) => f.role !== 'test')).toBe(true);
    }
    // Judas's own test rows stay out; his only listed fight is the second form in Full-Scale Offensive season 3.
    expect(entries.filter((e) => e.bossId === '3000291').every((e) => e.form === 'second form' && e.fights.every((f) => f.role !== 'test'))).toBe(true);
  });

  it('filters by mode, season and name', () => {
    expect(filterBossEntries(entries, { mode: 'rift' }).every((e) => e.mode === 'rift' && e.season === 3)).toBe(true);
    expect(filterBossEntries(entries, { season: 5, mode: 'chaos' }).length).toBeGreaterThan(0);
    expect(filterBossEntries(entries, { text: 'herald' }).every((e) => e.name === 'Herald of Judgment')).toBe(true);
    expect(filterBossEntries(entries, {})).toHaveLength(entries.length);
  });

  it('labels an entry and its weakness', () => {
    const herald = entries.find((e) => e.name === 'Herald of Judgment')!;
    // Chaos fights name the Chaos world they are played in, not the season number (the owner, 2026-11-29); other modes keep the season.
    expect(entryLabel(herald)).toBe('Chaos: Celestial Bulwark');
    expect(entryLabel({ mode: 'chaos', season: 1, half: null })).toBe('Chaos: Laboratory 0');
    expect([1, 2, 3, 4, 5].map(chaosWorldName)).toEqual(['Laboratory 0', 'Burning Life', 'Theater of Illusions', 'The Kaleidoscope Hatchery', 'Celestial Bulwark']);
    expect(chaosWorldName(99)).toBeNull();
    expect(entryLabel({ mode: 'chaos', season: 99, half: null })).toBe('Chaos season 99');
    expect(entryLabel({ mode: 'rift', season: 3, half: null })).toBe('The Great Rift season 3');
    expect(phaseSummary(herald, (a) => a)).toBe('instinct (phase 1), justice (phase 2)');
    expect(entryLabel({ mode: 'sortie', season: 5, half: 2 })).toBe('Full-Scale Offensive season 5, second half');
    expect(phaseSummary({ ...herald, phases: [], attributes: [] }, (a) => a)).toBe('No weakness in the game files');
  });
});

describe('Hunt fights (the game writes 토벌전, 2026-12-01)', () => {
  it('a hunt fight is a Chaos fight like a ranking fight: it gets its own entry with its phase and mechanics rows', () => {
    const model = bossData.bosses[0].id;
    const hunt: BossFight = {
      id: '5999001', model, monster: `${model}_01`, mode: 'chaos', season: 9, half: null, role: 'hunt', phase: 1, stageKind: 'BOSS_TYPE_A',
      attributes: ['justice'], factionEgo: null, hpPercent: 100,
      mechanics: [{ source: 'disaster_boss_rank_hunt_define', kind: 'ranking', title: 'Hunt rule', text: 'A fixture hunt mechanic' }],
    };
    const list = bossEntries({ ...bossData, encounters: [...bossData.encounters, hunt] });
    const entry = list.find((e) => e.id === `chaos:9:1:${model}`)!;
    expect(entry.fights.map((f) => f.role)).toEqual(['hunt']);
    expect(entry.phases).toEqual([{ phase: 1, attribute: 'justice', fightId: '5999001' }]);
    expect(entry.mechanics.map((m) => m.title)).toEqual(['Hunt rule']);
  });
});

describe('saved boss teams', () => {
  const now = '2026-11-23T00:00:00.000Z';
  it('saves once per member set, newest first, capped', () => {
    let all = saveBossTeam(undefined, 'b', ['olga', 'mika', 'rita'], now);
    expect(all.b).toHaveLength(1);
    all = saveBossTeam(all, 'b', ['rita', 'olga', 'mika'], now + '1');
    expect(all.b).toHaveLength(1);
    for (let i = 0; i < 10; i++) all = saveBossTeam(all, 'b', ['olga', `c${i}`], `t${i}`);
    expect(all.b).toHaveLength(MAX_SAVED_PER_BOSS);
    expect(all.b[0].members).toEqual(['olga', 'c9']);
    const id = all.b[0].id;
    all = removeBossTeam(all, 'b', id);
    expect(all.b).toHaveLength(MAX_SAVED_PER_BOSS - 1);
    for (const t of [...all.b]) all = removeBossTeam(all, 'b', t.id);
    expect(all.b).toBeUndefined();
  });

  it('loads old saves with no saved teams and keeps saved teams across a save/load round trip', () => {
    const old = JSON.parse(JSON.stringify(emptyAccount())) as { settings: Record<string, unknown> };
    delete old.settings.bossTeams;
    const loaded = parseAccount(old);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.value.account.settings.bossTeams).toEqual({});
    const withTeams = { ...emptyAccount(), settings: { ...emptyAccount().settings, bossTeams: saveBossTeam(undefined, 'chaos:5:1:3000532', ['olga', 'mika', 'rita'], now) } };
    const again = parseAccount(JSON.parse(JSON.stringify(withTeams)));
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.value.account.settings.bossTeams?.['chaos:5:1:3000532'][0].members).toEqual(['olga', 'mika', 'rita']);
  });
});
