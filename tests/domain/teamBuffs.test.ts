import { describe, expect, it } from 'vitest';
import rawTables from '@data/game/game-tables.json';
import { bundledGameData } from '@/domain/gameData';
import { fullyBuffed } from '@/domain/calc/fullyBuffed';
import type { SetSummary } from '@/domain/calc/sets';
import type { FinalStats, PartnerCombatBonus } from '@/domain/calc/stats';
import { TEAM_BUFF_FILE, TEAM_BUFFS, selectedTeamTotals, teamBuffOptions, teamBuffStatus, type GiverState } from '@/domain/calc/teamBuffs';

const gd = bundledGameData();

describe('team buff data (data/game/team-buffs.json)', () => {
  const tables = rawTables as unknown as { egoText: Record<string, Record<string, { text: string }>>; potentialText: Record<string, Record<string, { text: string }>> };
  const textOf = (characterId: string, source: string): string => {
    const [kind, rank] = source.split(' ');
    return kind === 'ego' ? (tables.egoText[characterId]?.[rank]?.text ?? '') : (tables.potentialText[characterId]?.[rank]?.text ?? '');
  };

  it("every effect's quote is a verbatim part of the rip's Ego / Potential text", () => {
    expect(TEAM_BUFFS.length).toBeGreaterThanOrEqual(10);
    for (const b of TEAM_BUFFS) {
      const text = textOf(b.characterId, b.source.kind + ' ' + b.source.rank);
      expect(text, b.id + ': ' + b.quote).toContain(b.quote);
    }
    for (const d of TEAM_BUFF_FILE.damageOnly) expect(textOf(d.characterId, d.source), d.characterId + ' ' + d.source).toContain(d.quote);
  });

  it('has unique ids, known characters, a stat value, and an attribute where the effect is limited to one', () => {
    const ids = new Set<string>();
    for (const b of TEAM_BUFFS) {
      expect(ids.has(b.id), b.id).toBe(false);
      ids.add(b.id);
      expect(gd.characterById[b.characterId], b.id).toBeTruthy();
      expect(b.value).toBeGreaterThan(0);
      if (b.to === 'attribute') expect(['passion', 'order', 'justice', 'void', 'instinct']).toContain(b.attribute);
      if (b.to === 'self') expect(b.counted).toBe('listOnly');
    }
  });

  it("finds Blazebell's E2 Crit Chance for Justice combatants (and not for others)", () => {
    const e2 = TEAM_BUFFS.find((b) => b.id === 'blazebell-e2-critrate')!;
    expect(e2).toMatchObject({ stat: 'critRate', value: 10, to: 'attribute', attribute: 'justice' });
    const giver: GiverState = { owned: true, ego: 2, potentialLevels: {} };
    expect(teamBuffStatus(e2, { characterId: 'rossweisse', attribute: 'justice' }, giver)).toEqual({ kind: 'available' });
    expect(teamBuffStatus(e2, { characterId: 'olga', attribute: 'instinct' }, giver)).toEqual({ kind: 'wrongAttribute' });
  });

  it('says what is missing: Ego level, not owned, Potential 7 off; a giver never buffs itself', () => {
    const e2 = TEAM_BUFFS.find((b) => b.id === 'blazebell-e2-critrate')!;
    const p7 = TEAM_BUFFS.find((b) => b.id === 'blazebell-p7-critdmg')!;
    const rw = { characterId: 'rossweisse', attribute: 'justice' as const };
    expect(teamBuffStatus(e2, rw, { owned: true, ego: 1, potentialLevels: {} })).toEqual({ kind: 'needsEgo', need: 2, have: 1 });
    expect(teamBuffStatus(e2, rw, { owned: false, ego: 6, potentialLevels: {} })).toEqual({ kind: 'notOwned' });
    expect(teamBuffStatus(e2, rw, undefined)).toEqual({ kind: 'notOwned' });
    expect(teamBuffStatus(p7, rw, { owned: true, ego: 0, potentialLevels: { '7': 0 } })).toEqual({ kind: 'potentialOff' });
    expect(teamBuffStatus(p7, rw, { owned: true, ego: 0, potentialLevels: {} })).toEqual({ kind: 'available' });
    expect(teamBuffStatus(e2, { characterId: 'blazebell', attribute: 'justice' }, { owned: true, ego: 6, potentialLevels: {} })).toEqual({ kind: 'self' });
  });

  it('lists only buffs that can reach the receiver and totals only the ticked, available ones', () => {
    const roster = { blazebell: { owned: true, ego: 2, potentialLevels: {} }, tiphera: { owned: true, ego: 0, potentialLevels: {} } };
    const options = teamBuffOptions({ characterId: 'rossweisse', attribute: 'justice' }, roster);
    const ids = options.map((o) => o.buff.id);
    expect(ids).toContain('blazebell-e2-critrate');
    expect(ids).toContain('tiphera-p7-critdmg'); // to allies: reaches everyone
    expect(ids).not.toContain('hilde-e6-critrate'); // Instinct only
    expect(options.every((o) => o.buff.counted === 'team')).toBe(true);
    const t = selectedTeamTotals(options, new Set(['blazebell-e2-critrate', 'blazebell-e6-critdmg', 'tiphera-p7-critdmg']));
    // E6 needs Ego E6 (Blazebell has E2): not counted
    expect(t).toMatchObject({ critRate: 10, critDmg: 10 });
    expect(t.used.map((o) => o.buff.id).sort()).toEqual(['blazebell-e2-critrate', 'tiphera-p7-critdmg']);
  });
});

describe('combat ledger (Fully buffed with conditions)', () => {
  const names = { set: (id: string) => gd.setById[id]?.name ?? id, stat: (id: string) => id };
  const sets = (id: string) => ({ counts: {}, incomplete: [], active: [{ setId: id, name: id, pieces: 4, equipped: 4, multiplicity: 1, effects: gd.setById[id].effects }] }) as unknown as SetSummary;

  it("Rossweisse-style: 50% Crit Chance + Veiled Radiance's +16 and a partner's +10 = 76%, each line with its condition", () => {
    const finals = { atk: 1206, critRate: 50, critDmg: 220.4 } as unknown as FinalStats;
    const partner = [
      { key: 'p0', partnerName: 'Sig', stat: 'critRate', value: 10, known: true, defaultUptime: 0.7, condition: 'When a Justice card is polarized (cannot stack)' },
      { key: 'p1', partnerName: 'Sig', stat: 'critDmg', value: 15, known: true, defaultUptime: 0.7, condition: 'Memory of a Past Life' },
    ] as PartnerCombatBonus[];
    const r = fullyBuffed(finals, sets('veiled-radiance'), partner, names, 'justice')!;
    expect(r.finals.critRate).toBe(76);
    expect(r.finals.critDmg).toBeCloseTo(235.4, 5);
    const crit = r.ledger.filter((e) => e.stat === 'critRate');
    expect(crit.map((e) => [e.from, e.kind, e.value, e.inColumn])).toEqual([['Veiled Radiance', 'set', 16, true], ['Sig', 'partner', 10, true]]);
    expect(crit[0].condition).toContain('8% per stack, max 2');
    expect(crit[1].condition).toContain('polarized');
    // the ledger adds up to the column
    expect(50 + crit.filter((e) => e.inColumn).reduce((t, e) => t + e.value, 0)).toBe(r.finals.critRate);
  });

  it('lists a one-damage-kind bonus in the ledger but not in the column', () => {
    const r = fullyBuffed({ atk: 1000, critRate: 14.9, critDmg: 137 } as unknown as FinalStats, sets('sanguine-thorn'), [], names, 'void')!;
    const dot = r.ledger.find((e) => e.scope === 'dot')!;
    expect(dot).toMatchObject({ stat: 'critDmg', value: 15, inColumn: false });
    const general = r.ledger.filter((e) => e.stat === 'critDmg' && e.inColumn).reduce((t, e) => t + e.value, 0);
    expect(r.finals.critDmg).toBe(137 + general);
  });

  it('shows the Crit Chance overflow past the 100% cap and keeps the cap', () => {
    const r = fullyBuffed({ atk: 1, critRate: 95, critDmg: 100 } as unknown as FinalStats, sets('veiled-radiance'), [], names, 'justice')!;
    expect(r.finals.critRate).toBe(100);
    expect(r.critRateUncapped).toBe(111);
  });
});
