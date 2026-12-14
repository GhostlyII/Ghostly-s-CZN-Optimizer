import { expect, it } from 'vitest';
import { fullyBuffed, scopedTotal } from '@/domain/calc/fullyBuffed';
import { bundledGameData } from '@/domain/gameData';
import type { SetSummary } from '@/domain/calc/sets';
import type { FinalStats, PartnerCombatBonus } from '@/domain/calc/stats';

const names = { set: (id: string) => id, stat: (id: string) => id };
const finals = { atk: 1000, critRate: 60, critDmg: 180 } as unknown as FinalStats;
const sets = (effects: unknown[], multiplicity = 1) =>
  ({ counts: {}, incomplete: [], active: [{ setId: 'thorn', name: 'Thorn', pieces: 4, equipped: 4, multiplicity, effects }] }) as unknown as SetSummary;

it('switches every combat-only Crit bonus on at full value, caps Crit Chance at 100% and keeps the rest', () => {
  const partner = [{ key: 'p0', partnerName: 'Emilie', stat: 'critRate', value: 45, known: true, defaultUptime: 0.5 }] as PartnerCombatBonus[];
  const r = fullyBuffed(finals, sets([{ kind: 'conditionalStat', stat: 'critDmg', value: 25 }, { kind: 'damageAmount', value: 10 }]), partner, names, 'void')!;
  expect(r.finals.critDmg).toBe(205);
  expect(r.finals.critRate).toBe(100);
  expect(r.critRateUncapped).toBe(105);
  expect(r.finals.atk).toBe(1000);
  expect(r.sources.map((s) => s.text)).toEqual(['+25% critDmg', '+10% damage', '+45% critRate']);
  expect(finals.critDmg).toBe(180);
});

it('shows nothing when no combat-only bonus is active', () => {
  expect(fullyBuffed(finals, sets([{ kind: 'stat', stat: 'atkPct', value: 10 }]), [], names, 'void')).toBeNull();
});

// Review 5.0.98 F2: the real set effects, by scope.
const gd = bundledGameData();
const realSet = (id: string) =>
  ({ counts: {}, incomplete: [], active: [{ setId: id, name: id, pieces: 4, equipped: 4, multiplicity: 1, effects: gd.setById[id].effects }] }) as unknown as SetSummary;
const renoa = { atk: 1000, critRate: 14.9, critDmg: 137 } as unknown as FinalStats;

it("keeps Sanguine Thorn's DoT-only Crit DMG out of the general Crit DMG and reports it separately", () => {
  const r = fullyBuffed(renoa, realSet('sanguine-thorn'), [], names, 'void')!;
  const general = gd.setById['sanguine-thorn'].effects.filter((e) => e.kind === 'conditionalStat' && e.stat === 'critDmg' && !e.appliesTo).reduce((t, e) => t + e.value, 0);
  expect(r.finals.critDmg).toBe(137 + general); // 162, not 177
  expect(r.scoped).toEqual([expect.objectContaining({ stat: 'critDmg', appliesTo: 'dot', value: 15 })]);
  expect(scopedTotal(r, 'critDmg', 'dot')).toBe(137 + general + 15);
  expect(r.sources.some((s) => s.text.includes('DoT'))).toBe(false);
  expect(r.scoped[0].text).toContain('DoT damage only');
});

it("gives Snowflake's Justice-only parts to Justice characters only", () => {
  const voidR = fullyBuffed(renoa, realSet('snowflake-of-our-first-meeting'), [], names, 'void')!;
  expect(voidR.finals.critDmg).toBe(137); // not 152
  expect(voidR.sources.map((s) => s.text)).toEqual(['+20% damage']); // the part for every ally's Attack cards
  const justice = fullyBuffed(renoa, realSet('snowflake-of-our-first-meeting'), [], names, 'justice')!;
  expect(justice.finals.critDmg).toBe(152);
  expect(justice.sources.map((s) => s.text)).toEqual(['+20% damage', '+10% damage (Justice cards)', '+15% critDmg (Justice cards)']);
});

it('still caps Crit Chance at 100% with scoped bonuses present', () => {
  const r = fullyBuffed({ ...renoa, critRate: 95 } as FinalStats, realSet('veiled-radiance'), [], names, 'justice')!;
  expect(r.finals.critRate).toBe(100);
  expect(r.critRateUncapped).toBeGreaterThan(100);
  expect(fullyBuffed({ ...renoa, critRate: 95 } as FinalStats, realSet('veiled-radiance'), [], names, 'void')?.finals.critRate ?? 95).toBe(95);
});
