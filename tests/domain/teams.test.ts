import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { disjointRow, disjointSet, guideLeads, mainDps, recency, recommendTeams, teamOptions, teamSourceLines, teamsFor, generatedTeams, type TeamOption, type TeamQuery } from '@/domain/teams/recommend';

const gd = bundledGameData();
const all = new Set(gd.characters.map((c) => c.id));
// A made-up build value per character, so the order depends on it.
const value = (id: string) => (id.charCodeAt(0) * 7 + id.length * 13) % 120;
const q = (over: Partial<TeamQuery>): TeamQuery => ({ weaknesses: ['void'], owned: all, value, count: 3, noShared: false, ...over });

describe('team data', () => {
  it("loads Sproot's teams in his order, his role columns, and Prydwen's teams", () => {
    expect(gd.teams.filter((t) => t.source === 'sproot-teams')).toHaveLength(205);
    expect(gd.teams.filter((t) => t.source === 'prydwen-teams')).toHaveLength(44);
    // Anika's two Prydwen teams, copied by the owner from her live page: both were already T1 teams on
    // other characters' pages, so they merge and keep the tier, now also listed on Anika's page.
    expect(gd.teams.find((t) => t.source === 'prydwen-teams' && t.members.join() === 'hugo,chizuru,anika')).toMatchObject({ tier: 'T1', pages: ['anika', 'chizuru'] });
    expect(gd.teams.find((t) => t.source === 'prydwen-teams' && t.members.join() === 'sereniel,selena,anika')).toMatchObject({ tier: 'T1', pages: ['anika', 'selena', 'sereniel'] });
    // Olga's tab: Arabella + Olga + Tiphera is Sproot's first pick.
    expect(gd.teams.find((t) => t.source === 'sproot-teams' && t.members.join() === 'arabella,olga,tiphera')).toMatchObject({ rank: 0, ranks: { olga: 0 } });
    // The teams the owner added that did not fit on the screenshots.
    for (const m of [['nine', 'beryl', 'tiphera'], ['nine', 'beryl', 'orlea'], ['diana', 'hugo', 'narja']]) expect(gd.teams.some((t) => t.source === 'sproot-teams' && [...t.members].sort().join() === [...m].sort().join())).toBe(true);
    expect(gd.teamRoles.olga.map((c) => [c.label, c.category])).toEqual([
      ['Buff/Debuff', 'buff'],
      ['Draw', 'draw'],
      ['AP', 'ap'],
      ['Agony', 'other'],
      ['Fracture', 'other'],
    ]);
    expect(gd.teamRoles.rei.find((c) => c.label === 'Draw')?.members).toContain('sereniel');
    // Supports never lead a team; Prydwen's priority: active DPS 0, active DPS that can support 1,
    // passive DPS 2, Sproot-only leader that Prydwen lists as support 3.
    // Tiphera is a support and Hugo a follow-up attacker (owner's corrections), whatever Prydwen lists.
    for (const s of ['nia', 'veronica', 'cassius', 'narja', 'mika', 'adelheid', 'rei', 'orlea', 'owen', 'anika', 'tiphera', 'hugo']) expect(gd.damageDealers).not.toContain(s);
    expect([gd.mainDpsTier.arabella, gd.mainDpsTier.olga, gd.mainDpsTier.selena, gd.mainDpsTier.hilde, gd.mainDpsTier.lucas]).toEqual([0, 1, 2, 1, 3]);
    expect(gd.supportRoles.tiphera).toEqual(['heal', 'ap']);
    expect(gd.supportRoles.cassius).toEqual(['buff', 'draw', 'heal']);
  });
});

describe('team recommender', () => {
  it("ranks main DPS strictly: DPS priority, then the guides' leaders, builds only break ties", () => {
    // Sproot and Prydwen lead most Order teams with Nine, then Yuki: they lead over a better-built
    // Amir, and Tiphera (a support) never leads, however well built.
    expect(guideLeads(gd, 'nine')).toBeGreaterThan(guideLeads(gd, 'yuki'));
    expect(guideLeads(gd, 'yuki')).toBeGreaterThan(guideLeads(gd, 'amir'));
    expect(mainDps(gd, ['amir', 'yuki', 'tiphera'], 'order', (id) => (id === 'yuki' ? 0 : 140))).toBe('yuki');
    const owned = new Set(['nine', 'yuki', 'amir', 'luke', 'tiphera', 'orlea', 'beryl', 'narja', 'mika', 'cassius', 'veronica', 'rita', 'nia', 'rei']);
    const order = teamOptions(gd, q({ weaknesses: ['order'], owned, value: (id) => (id === 'nine' || id === 'yuki' ? 20 : 140) }), 'order');
    expect(order.some((o) => o.main === 'tiphera')).toBe(false);
    expect(order[0].main).toBe('nine');
    expect(order.find((o) => o.main !== 'nine')?.main).toBe('yuki');
    // With the same main DPS, Sproot's first pick on their tab beats a better-built team.
    const nine = order.filter((o) => o.main === 'nine');
    expect(nine[0].kind).toBe('sproot-own');
    expect(nine[0].team?.ranks?.nine).toBe(Math.min(...nine.filter((o) => o.kind === 'sproot-own').map((o) => o.team!.ranks!.nine)));
  });

  it('leads with the damage dealer of the weakness attribute', () => {
    // A pure active DPS leads over one that can also support, however well built.
    expect(mainDps(gd, ['arabella', 'olga', 'tiphera'], 'instinct', (id) => (id === 'olga' ? 99 : 10))).toBe('arabella');
    expect(mainDps(gd, ['olga', 'selena', 'sereniel'], 'instinct', (id) => (id === 'olga' ? 99 : 10))).toBe('sereniel');
    expect(mainDps(gd, ['nine', 'tiphera', 'orlea'], 'order', (id) => (id === 'tiphera' ? 99 : 10))).toBe('nine');
    expect(mainDps(gd, ['olga', 'cassius', 'mika'], 'instinct', () => 50)).toBe('olga');
    // Passive DPS lead only without an active one of the attribute. Hugo (follow-up attacks) never leads.
    expect(mainDps(gd, ['heidemarie', 'hugo', 'cassius'], 'order', () => 50)).toBeNull();
    expect(mainDps(gd, ['khalipe', 'hugo', 'cassius'], 'instinct', () => 50)).toBe('khalipe');
    expect(mainDps(gd, ['heidemarie', 'selena', 'cassius'], 'passion', (id) => (id === 'selena' ? 99 : 10))).toBe('heidemarie');
    expect(mainDps(gd, ['fei', 'tressa', 'cassius'], 'void', (id) => (id === 'fei' ? 99 : 10))).toBe('tressa');
    expect(mainDps(gd, ['nia', 'veronica', 'cassius'], 'all', () => 50)).toBeNull();
    for (const o of teamOptions(gd, q({}), 'void')) {
      expect(gd.characterById[o.main].attribute).toBe('void');
      expect(o.members[0]).toBe(o.main);
      expect(o.roles[0]).toMatchObject({ characterId: o.main, roles: ['Main DPS'] });
    }
  });

  it("puts the game's party first, then Sproot's earlier picks for the same main DPS, labels roles, and builds teams from roles", () => {
    const opts = teamOptions(gd, q({ weaknesses: ['instinct'], value: () => 50 }), 'instinct');
    // Game round (2026-12-05): the game's Arabella + Olga + Mika party leads (it is also Sproot's, shown once); Sproot's first pick on Arabella's tab follows.
    const arabella = opts.filter((o) => o.main === 'arabella');
    expect([...arabella[0].members].sort()).toEqual(['arabella', 'mika', 'olga']);
    expect(arabella[0].kind).toBe('game');
    expect(arabella[0].attribution.community).toContain('Sproot');
    expect([...arabella[1].members].sort()).toEqual(['arabella', 'cassius', 'hilde']);
    // Olga next to Arabella: her support role (Prydwen: Buffer) comes before Sub DPS; Tiphera heals.
    const t = opts.find((o) => o.key === 'arabella+olga+tiphera')!;
    const roles = Object.fromEntries(t.roles.map((r) => [r.characterId, r.roles]));
    expect(roles.arabella).toEqual(['Main DPS']);
    expect(roles.olga[0]).toBe('Buff/Debuff');
    expect(roles.olga).toContain('Sub DPS');
    expect(roles.tiphera.some((r) => r === 'Heal' || r === 'AP')).toBe(true);
    // No example team in the roster: a team built from the main DPS's role columns.
    const owned = new Set(['olga', 'cassius', 'veronica', 'mika']);
    const built = teamOptions(gd, q({ weaknesses: ['instinct'], owned, value: () => 50 }), 'instinct');
    expect(built.find((o) => o.main === 'olga' && o.kind === 'built')).toBeTruthy();
  });

  it('without "no shared characters": the best team of each main DPS first', () => {
    const r = recommendTeams(gd, q({ count: 4 }));
    const col = r.rows.map((row) => row[0]).filter((t): t is TeamOption => !!t);
    expect(col.length).toBe(4);
    expect(new Set(col.map((t) => t.main)).size).toBe(col.length);
  });

  it('one weakness with "no shared characters": teams share no character (checked against every combination)', () => {
    for (const w of ['void', 'instinct', 'all'] as const) {
      const opts = teamOptions(gd, q({ weaknesses: [w] }), w).slice(0, 14);
      for (const count of [2, 3]) {
        const got = disjointSet(opts, count).teams;
        const m = got.flatMap((t) => t.members);
        expect(new Set(m).size).toBe(m.length);
        let best = [0, 0];
        const rec = (from: number, chosen: TeamOption[]) => {
          const k = [chosen.length, chosen.reduce((s, t) => s + t.score, 0)];
          if (k[0] > best[0] || (k[0] === best[0] && k[1] > best[1] + 1e-9)) best = k;
          if (chosen.length === count) return;
          for (let i = from; i < opts.length; i++) if (!opts[i].members.some((x) => chosen.some((c) => c.members.includes(x)))) rec(i + 1, [...chosen, opts[i]]);
        };
        rec(0, []);
        expect(got.length).toBe(best[0]);
        expect(got.reduce((s, t) => s + t.score, 0)).toBeCloseTo(best[1], 6);
      }
    }
  });

  it('several weaknesses: each row shares no character, and a column never repeats a team', () => {
    const r = recommendTeams(gd, q({ weaknesses: ['passion', 'instinct', 'order'], noShared: true, count: 3 }));
    expect(r.rows).toHaveLength(3);
    for (const row of r.rows) {
      const m = row.flatMap((t) => t?.members ?? []);
      expect(new Set(m).size).toBe(m.length);
      row.forEach((t, i) => t && expect(gd.characterById[t.main].attribute).toBe(r.weaknesses[i]));
    }
    for (let c = 0; c < 3; c++) {
      const keys = r.rows.map((row) => row[c]?.key).filter(Boolean);
      expect(new Set(keys).size).toBe(keys.length);
    }
    // The row search is exact on a small case: most columns filled, then the highest total.
    const cols = (['passion', 'instinct'] as const).map((w) => teamOptions(gd, q({ weaknesses: [w] }), w).slice(0, 8));
    const { row } = disjointRow(cols);
    let best = 0;
    for (const a of [null, ...cols[0]]) for (const b of [null, ...cols[1]]) if (!a || !b || !a.members.some((m) => b.members.includes(m))) best = Math.max(best, (a ? 1e6 + a.score : 0) + (b ? 1e6 + b.score : 0));
    expect(row.reduce((s, t) => s + (t ? 1e6 + t.score : 0), 0)).toBeCloseTo(best, 6);
  });

  it('leaves a slot empty when the roster cannot make another team', () => {
    const owned = new Set(['olga', 'arabella', 'tiphera', 'mika']);
    const r = recommendTeams(gd, q({ weaknesses: ['instinct'], owned, noShared: true, count: 3 }));
    expect(r.rows.filter((row) => row[0]).length).toBe(1);
    expect(r.rows[1][0]).toBeNull();
    expect(recommendTeams(gd, q({ weaknesses: ['justice'], owned })).rows.every((row) => row[0] === null)).toBe(true);
  });

  it('stays fast with the whole roster, five rows and every weakness', () => {
    const t0 = performance.now();
    const r = recommendTeams(gd, q({ weaknesses: ['passion', 'order', 'justice', 'void', 'instinct'], noShared: true, count: 5 }));
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(r.rows[0].filter(Boolean).length).toBeGreaterThanOrEqual(4);
  });
});

describe('no repeats anywhere, locked teams and New teams (the owner, 2026-10-29)', () => {
  const weaknesses = ['passion', 'instinct', 'order'] as const;
  const membersIn = (r: { rows: (TeamOption | null)[][] }) => r.rows.flat().flatMap((t) => t?.members ?? []);

  it('allDistinct: no character twice in any row or column; empty cells instead of repeats', () => {
    const r = recommendTeams(gd, q({ weaknesses: [...weaknesses], noShared: true, allDistinct: true, count: 5 }));
    const m = membersIn(r);
    expect(m.length).toBeGreaterThan(0);
    expect(new Set(m).size).toBe(m.length);
    r.rows.flat().forEach((t, i) => t && expect(gd.characterById[t.main].attribute).toBe(weaknesses[i % 3]));
    // A small roster runs out instead of repeating.
    const owned = new Set(['olga', 'arabella', 'tiphera', 'mika', 'cassius', 'veronica']);
    const small = recommendTeams(gd, q({ weaknesses: [...weaknesses], owned, noShared: true, allDistinct: true, count: 3 }));
    const sm = membersIn(small);
    expect(new Set(sm).size).toBe(sm.length);
    expect(small.rows.flat().some((t) => t === null)).toBe(true);
  });

  it('without allDistinct the first row is unchanged (same ranking)', () => {
    const base = recommendTeams(gd, q({ weaknesses: [...weaknesses], noShared: true, count: 3 }));
    const glob = recommendTeams(gd, q({ weaknesses: [...weaknesses], noShared: true, allDistinct: true, count: 3 }));
    expect(glob.rows[0].map((t) => t?.key)).toEqual(base.rows[0].map((t) => t?.key));
  });

  it('a locked team stays in its cell and, with no repeats, reserves its members', () => {
    const base = recommendTeams(gd, q({ weaknesses: [...weaknesses], noShared: true, allDistinct: true, count: 3 }));
    const lock = base.rows[1][2]!;
    const locked = [[], [null, null, lock]];
    for (const opts of [{}, { noShared: true }, { noShared: true, allDistinct: true }]) {
      const r = recommendTeams(gd, q({ weaknesses: [...weaknesses], count: 3, locked, ...opts }));
      expect(r.rows[1][2]).toBe(lock);
      expect(r.rows.flat().filter((t) => t?.key === lock.key && t !== lock)).toHaveLength(0);
    }
    const r = recommendTeams(gd, q({ weaknesses: [...weaknesses], noShared: true, allDistinct: true, count: 3, locked }));
    const m = membersIn(r);
    expect(new Set(m).size).toBe(m.length);
    // Single weakness: the lock's members are not reused by the other teams.
    const one = recommendTeams(gd, q({ weaknesses: ['order'], noShared: true, count: 3 }));
    const r1 = recommendTeams(gd, q({ weaknesses: ['order'], noShared: true, count: 3, locked: [[], [], [one.rows[0][0]]] }));
    expect(r1.rows[2][0]).toBe(one.rows[0][0]);
    const m1 = membersIn(r1);
    expect(new Set(m1).size).toBe(m1.length);
  });

  it('New teams: skipped teams are not offered again; the next ones follow the same ranking', () => {
    for (const noShared of [false, true]) {
      const first = recommendTeams(gd, q({ weaknesses: ['order'], noShared, count: 3 }));
      const shown = new Set(first.rows.map((row) => row[0]!.key));
      const next = recommendTeams(gd, q({ weaknesses: ['order'], noShared, count: 3, skip: [shown] }));
      for (const row of next.rows) if (row[0]) expect(shown.has(row[0].key)).toBe(false);
      if (!noShared) {
        const ranked = teamOptions(gd, q({ weaknesses: ['order'] }), 'order').filter((o) => !shown.has(o.key));
        expect(next.rows[0][0]?.score).toBe(Math.max(...ranked.map((o) => o.score)));
      }
    }
  });
});

describe('newest characters and "Find best teams for" (the owner, 2026-10-22)', () => {
  const all = new Set(gd.characters.map((c) => c.id));
  const flat = () => 50;

  it('ranks characters by release order (the game id: higher is newer); Dahlia is the newest', () => {
    expect(recency(gd, 'dahlia')).toBe(1);
    expect(recency(gd, 'blazebell')).toBeLessThan(1);
    expect(recency(gd, 'blazebell')).toBeGreaterThan(recency(gd, 'rossweisse'));
    expect(recency(gd, 'rossweisse')).toBeLessThan(1);
    expect(recency(gd, 'rossweisse')).toBeGreaterThan(recency(gd, 'olga'));
    expect(recency(gd, 'olga')).toBeGreaterThan(recency(gd, 'nia'));
    expect(recency(gd, 'tenebria')).toBeGreaterThan(recency(gd, 'kayron'));
  });

  it("lists Rossweisse's Prydwen teams for her, and nothing that needs a teammate you do not own", () => {
    const teams = teamsFor(gd, 'rossweisse', all, flat, 5);
    const prydwen = teams.filter((t) => t.kind === 'prydwen').map((t) => t.members.join('+'));
    expect(prydwen).toEqual(expect.arrayContaining(['rossweisse+tiphera+nia', 'rossweisse+tiphera+owen']));
    expect(teams.every((t) => t.main === 'rossweisse')).toBe(true);
    expect(teamsFor(gd, 'rossweisse', new Set(['rossweisse']), flat, 5).filter((t) => t.kind !== 'built')).toEqual([]);
  });

  it("puts Sproot's teams before Prydwen's, then teams built from roles", () => {
    const order = { 'sproot-own': 0, sproot: 1, prydwen: 2, game: 2, built: 3 } as const;
    const kinds = teamsFor(gd, 'hugo', all, flat, 20).map((t) => order[t.kind]);
    expect(kinds.length).toBeGreaterThan(1);
    expect([...kinds].sort((a, b) => a - b)).toEqual(kinds);
    expect(kinds[0]).toBeLessThan(2);
  });

  it('leads a Justice team with the newest Justice damage dealer of the same priority tier', () => {
    const justice = gd.characters.filter((c) => c.attribute === 'justice' && gd.damageDealers.includes(c.id) && gd.mainDpsTier[c.id] === gd.mainDpsTier.rossweisse).map((c) => c.id);
    // 2026-12-01: Dahlia (30138) is tier 1 (offense that also supports), Rossweisse tier 0, so Rossweisse still leads.
    expect(gd.mainDpsTier.dahlia).toBe(1);
    expect(justice).not.toContain('dahlia');
    expect(mainDps(gd, justice, 'justice', flat)).toBe('rossweisse');
  });
});

describe('generated teams beyond the guides (Sproot unit roles + Prydwen synergies, the owner 2026-10-22)', () => {
  const all = new Set(gd.characters.map((c) => c.id));
  const flat = () => 50;

  it('loads Sproot unit roles and Prydwen synergies', () => {
    expect(gd.unitRoles.adelheid).toEqual(expect.arrayContaining(['Small Shield', 'Draw', 'Healing']));
    expect(gd.unitRoles.sereniel).toContain('Agony');
    expect(gd.synergies.rossweisse).toEqual(expect.arrayContaining(['tiphera', 'nia', 'owen']));
  });

  it("fills Rossweisse's list after the guide and game teams, mostly with her named partners", () => {
    const teams = teamsFor(gd, 'rossweisse', all, flat, 8);
    expect(teams).toHaveLength(8);
    // Game round (2026-12-05): the game's own Shavrakhar parties (Rossweisse + Blazebell + Rita / Dahlia) come first; Prydwen's Rossweisse + Blazebell + Dahlia
    // is the same party as the game's, so it shows once with both attributions, and Prydwen's other three follow as community alternatives.
    const guides = teams.filter((t) => t.kind !== 'built');
    expect(guides.map((t) => t.kind)).toEqual(['game', 'game', 'prydwen', 'prydwen', 'prydwen']);
    const withDahlia = guides.find((t) => t.members.includes('dahlia'))!;
    expect(withDahlia.kind).toBe('game');
    expect(withDahlia.attribution.game).toEqual([{ boss: 'Shavrakhar', phase: 2 }]);
    expect(withDahlia.attribution.community).toEqual(['Prydwen']);
    expect(teamSourceLines(withDahlia.attribution, withDahlia.kind)).toEqual({ lead: 'Game recommendation · Shavrakhar phase 2', credit: 'Also listed by Prydwen' });
    const community = guides.filter((t) => t.kind === 'prydwen');
    for (const t of community) expect(teamSourceLines(t.attribution, t.kind)).toEqual({ lead: 'Community alternative', credit: 'Credit: Prydwen' });
    expect(teams.slice(0, guides.length).every((t) => t.kind !== 'built')).toBe(true);
    const gen = teams.filter((t) => t.kind === 'built');
    expect(gen.length).toBeGreaterThanOrEqual(3);
    const partners = new Set(gd.synergies.rossweisse);
    expect(gen.filter((t) => t.members.slice(1).some((m) => partners.has(m))).length).toBe(gen.length);
  });

  it('builds teams that bring Draw or AP, and never three pure damage dealers', () => {
    const q = { weaknesses: ['all' as const], owned: all, value: flat, count: 5, noShared: false };
    for (const t of generatedTeams(gd, q, 'rossweisse', 10)) {
      const cats = t.roles.slice(1).flatMap((r) => r.roles);
      expect(cats.some((c) => c === 'Draw' || c === 'AP')).toBe(true);
      expect(t.roles.slice(1).every((r) => r.roles.length === 1 && r.roles[0] === 'Sub DPS')).toBe(false);
    }
  });
});

describe("Prydwen's character reviews in team building (review-kits.json, 2026-10-22)", () => {
  it('loads what each kit needs and gives, and adds the teammates the reviews name', () => {
    expect(Object.keys(gd.kits)).toHaveLength(gd.characters.length);
    expect(gd.kits.rin.avoid).toContain('attacks');
    expect(gd.synergies.fei).toEqual(expect.arrayContaining(['veronica', 'beryl', 'rei']));
  });

  it("keeps attack-spamming teammates away from Rin (allies' Attack Cards end Dark Mist Stance)", () => {
    const query = q({ value: () => 0 });
    const mates = generatedTeams(gd, query, 'rin', 10).flatMap((t) => t.members.slice(1));
    for (const spammer of ['luke', 'tressa', 'diana']) expect(mates).not.toContain(spammer);
  });

  it('pairs a draw-hungry, Morale-loving damage dealer with a drawer and an additive buffer', () => {
    const top = generatedTeams(gd, q({ value: () => 0 }), 'fei', 1)[0];
    const gives = top.members.slice(1).flatMap((m) => gd.kits[m]?.gives ?? []);
    expect(gives).toEqual(expect.arrayContaining(['draw', 'additive']));
  });
});

describe('Kayron is recommended last (the owner, 2026-10-22)', () => {
  it('ranks teams Kayron leads after every other team', () => {
    expect(gd.lastPriority).toEqual(['kayron']);
    const opts = teamOptions(gd, q({ weaknesses: ['void'] }), 'void');
    const firstKayron = opts.findIndex((o) => o.main === 'kayron');
    expect(firstKayron).toBeGreaterThan(-1);
    expect(opts.slice(firstKayron).every((o) => o.main === 'kayron')).toBe(true);
  });
});
