import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache, judgeRelic } from '@/domain/relics/advisor';
import { relicLineState } from '@/domain/relics/relicCombat';
import { relicData } from '@/domain/relics/relics';
import { supportValues } from '@/domain/relics/supportValue';
import { bundledGameData } from '@/domain/gameData';

// 1.0 (the owner, 2026-12-10): per-character relic suggestions make sense for each character and role.
const gd = bundledGameData();
const relic = (name: string) => relicData.items.find((i) => i.name === name)!;
const who = (id: string) => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id))!;

describe('support value (team pieces)', () => {
  const val = (name: string, id = 'nia') => supportValues(relic(name), { id, name: who(id).name });
  it("counts only the team line: Criticism of Discord is the wearer's Attack, not the team's", () => {
    expect(val('Criticism of Discord').teamDamage).toBe(0);
    expect(val('Tentacles of a Ruined Age').teamDamage).toBe(8);
  });
  it('an always-on team buff outranks a bigger conditional one', () => {
    expect(val('Tentacles of a Ruined Age').teamDamage).toBeGreaterThan(val('Runic Hammer').teamDamage);
  });
  it("a damage dealer's verdict carries no team value (its ranking is unchanged)", () => {
    clearRelicAdvisorCache();
    expect(judgeRelic(relic('Tentacles of a Ruined Age'), who('luke')).team).toBeUndefined();
  });
  it("supports pick the always-on team weapon, not the wearer's own Attack piece", () => {
    clearRelicAdvisorCache();
    const nia = adviseRelics(who('nia'), { chaos: 'chaos_10' });
    expect(nia.find((s) => s.slot === 'weapon')!.pick!.item.name).toBe('Tentacles of a Ruined Age');
  });
});

describe('Tenebria and Eye of the Eyeless in the Optimizer line state', () => {
  it('counts the Eye line: her Rhythm cards are Basic and deal damage (Arpeggio multiplies by card amount)', () => {
    const eye = relicData.items.find((i) => i.name === 'Eye of the Eyeless')!;
    const states = (eye.effects ?? []).map((_, i) => relicLineState('tenebria', eye, i)).filter(Boolean);
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((s) => s!.share > 0)).toBe(true);
  });
});

describe('support value reads the text, not the line kinds', () => {
  it("The Final Command (+3% Attack to allies) counts team damage, Quantum Collector's own Damage part does not (only the wearer's Shield / Heal)", () => {
    const final = supportValues(relic('The Final Command'), { id: 'anika', name: 'Anika' });
    expect(final.teamDamage).toBeGreaterThan(0);
    // Quantum Collector: "increase Damage, Shield Gain, Heal Amounts of this unit by 20%": only the wearer's Shield / Heal count (10), never team or own damage.
    const q = supportValues(relic('Quantum Collector'), { id: 'anika', name: 'Anika' });
    expect(q.teamDamage).toBe(0);
    expect(q.own).toBe(10);
  });
});

describe('Optimizer card limits: the focus-card fallback reaches only characters whose damaging focus list is empty (Tenebria, Maribell)', () => {
  it('lists exactly who it touches (a change here changes Optimizer line shares)', async () => {
    const { damagingFocusCards, saveDataFocus } = await import('@/domain/relics/saveDataFocus');
    const { allCharacterPlay } = await import('@/domain/relics/characterPlay');
    const touched = Object.keys(allCharacterPlay()).filter((id) => !damagingFocusCards(id).length && saveDataFocus(id).cards.some((c) => c.effects.some((e) => e.kind === 'damage' && !e.status)));
    expect(touched).toEqual(['tenebria', 'maribell']);
  });
});

describe('General relic availability', () => {
  it('Criticism of Discord stays in General and has a Senectus drop without a world mapping', async () => {
    const { filterRelics, CHAOS_WORLDS } = await import('@/domain/relics/relics');
    const criticism = relic('Criticism of Discord');
    expect(criticism.obtain?.monsterDrops).toEqual(['Senectus']);
    expect(filterRelics([criticism], { world: 'general' })).toEqual([criticism]);
    for (const world of CHAOS_WORLDS) expect(filterRelics([criticism], { world }), world).toEqual([]);
  });
});
