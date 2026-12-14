import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { relicData } from '@/domain/relics/relics';
import { estimateColumn } from '@/domain/relics/damageEstimate';
import { kitAbilities, kitOf, mainCard } from '@/domain/relics/kit';
import { supportBreadth, teamsForByAttribute } from '@/domain/teams/recommend';
import { sortFragments } from '@/domain/inventory/filter';

const gd = bundledGameData();
const est = (id: string) => { const kit = kitOf(id); const card = mainCard(kit); return { name: id, kit, card, abilities: kitAbilities(kit, card ? [card] : []), ap: 3, enemies: 1 }; };
const input = { atk: 1000, def: 600, baseDef: 400, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36, defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier' as const, shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '' };

describe('5.0.122 additions', () => {
  it('relic estimate (5.0.127 kit-aware): a critical hit is the normal hit x Crit DMG and a weakness hit x 1.25', () => {
    const e = estimateColumn(null, input, est(gd.characters[0].id));
    expect(e.rows.crit).toBeCloseTo(e.rows.normal! * 1.5, 5);
    expect(e.rows.weakness).toBeCloseTo(e.rows.normal! * 1.25, 5);
  });

  it('one team per attribute, only the picked attributes when a weakness is chosen', () => {
    const owned = new Set(gd.characters.map((c) => c.id));
    const id = gd.characters[0].id;
    const all = teamsForByAttribute(gd, id, owned, () => 0, null);
    const attrs = all.map((g) => g.attribute);
    expect(new Set(attrs).size).toBe(attrs.length);
    for (const g of all) expect(g.teams).toHaveLength(1);
    if (attrs.length) {
      const one = teamsForByAttribute(gd, id, owned, () => 0, [attrs[0]], 2);
      expect(one.map((g) => g.attribute)).toEqual([attrs[0]]);
    }
  });

  it('support breadth is inferred and may be unknown', () => {
    expect(['general', 'specialised', 'unknown']).toContain(supportBreadth(gd.characters[0].id));
    expect(supportBreadth('no-such-character')).toBe('unknown');
  });

  it('sorts by piece grade through the supplied grader', () => {
    const f = (id: string) => ({ id, updatedAt: '', createdAt: '', level: 0, rarity: 'rare', slot: 'shock', setId: 'x', mainStat: { stat: 'atk', value: 1 }, substats: [], tags: [] }) as never;
    const list = [f('a'), f('b'), f('c')];
    const pct: Record<string, number> = { a: 60, b: 113, c: 80 };
    const out = sortFragments(gd, list, 'grade', 'desc', undefined, (x) => pct[(x as { id: string }).id]);
    expect(out.map((x) => (x as { id: string }).id)).toEqual(['b', 'c', 'a']);
  });
});

import { judgeRelic, advisorCharacter } from '@/domain/relics/advisor';
describe('relic Why text (2026-11-27)', () => {
  it('never starts with the role label, and a role-only "does not fit" reason is left out', () => {
    const who = advisorCharacter('rossweisse', null, 'dps');
    if (!who) return;
    for (const item of relicData.items.slice(0, 80)) {
      const v = judgeRelic(item, who);
      for (const r of v.reasons) expect(r).not.toMatch(/^(DPS|Support): /);
    }
  });
});

describe('Open in Teams per-attribute list (5.0.123)', () => {
  it('lists up to 3 teams per attribute with the character as Main DPS first', () => {
    const owned = new Set(gd.characters.map((c) => c.id));
    for (const c of gd.characters.slice(0, 12)) {
      for (const g of teamsForByAttribute(gd, c.id, owned, () => 0, null, 3)) {
        expect(g.teams.length).toBeLessThanOrEqual(3);
        const ranks = g.teams.map((t) => (t.main === c.id ? 0 : t.roles.find((m) => m.characterId === c.id)?.roles.some((r) => /sub/i.test(r)) ? 1 : 2));
        expect(ranks[0]).toBe(Math.min(...ranks)); // the first team is the best-ranked one (Main DPS when possible)
        expect(new Set(g.teams.map((t) => t.key)).size).toBe(g.teams.length); // no team twice
        // Each alternative shares no more teammates with the first team than a later pick could have avoided: never a repeat of the whole team.
        for (const t of g.teams.slice(1)) expect(t.members.filter((m) => m !== c.id && g.teams[0].members.includes(m)).length).toBeLessThan(t.members.length - 1);
      }
    }
  });
});

import { MAX_COMPARE, relicCompareMatrix, sameSlotOk } from '@/domain/relics/rosterPicks';
describe('relic compare helpers (5.0.123)', () => {
  it('builds one row per fact with a cell per piece, up to four', () => {
    const items = relicData.items.filter((i) => i.slot === relicData.items[0].slot).slice(0, MAX_COMPARE);
    const rows = relicCompareMatrix(items);
    expect(MAX_COMPARE).toBe(4);
    expect(rows.map((r) => r.label)).toContain('Effects');
    for (const r of rows) expect(r.cells).toHaveLength(items.length);
    expect(rows.find((r) => r.label === 'Slot')!.same).toBe(true);
  });
  it('allows only the same slot as the pieces already compared', () => {
    const a = relicData.items[0];
    const other = relicData.items.find((i) => i.slot !== a.slot)!;
    const same = relicData.items.find((i) => i.slot === a.slot && i.id !== a.id)!;
    expect(sameSlotOk([a], same)).toBe(true);
    expect(sameSlotOk([a], other)).toBe(false);
    expect(sameSlotOk([], other)).toBe(true);
  });
});
