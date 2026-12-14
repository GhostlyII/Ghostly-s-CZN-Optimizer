import { beforeEach, describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache, judgeRelic, type AdvisorCharacter, type RelicVerdict } from '@/domain/relics/advisor';
import { PEAK_AP, kitOf, isX } from '@/domain/relics/kit';
import { kitGain } from '@/domain/relics/kitGain';
import { lineWords } from '@/domain/relics/lineWords';
import { bundledGameData } from '@/domain/gameData';
import { relicData } from '@/domain/relics/relics';

// 2026-12-12 (the owner, items 7-11): self lines are never "team", reasons name what the line does, estimates are labelled, one AP for every estimate.
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const who = (id: string): AdvisorCharacter => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, null, id), null)!;
const allText = (v: RelicVerdict): string[] => [...v.reasons, ...(v.gain?.notes ?? []), v.estimate ?? '', v.fallbackNote ?? '', ...v.lines.map((l) => l.reason)].filter(Boolean);
const TEAM_WORDS = /\b(ally|allies|Combatants?)\b/i;

beforeEach(() => clearRelicAdvisorCache());

describe('item 7: a line the game words with "this unit" is never described as helping the team', () => {
  const cube = relic('eq_pub_032'); // "When a card is Discarded, +15% Damage Amount to this unit for 1 turn (max 3 times)"

  it('the import reads the scope of Dimensional Cube from the game text (no ally in it), so it is a self line', () => {
    expect(cube.lines[0].scope).toBe('self');
    expect(cube.lines[0].text).toMatch(/by an ally/);
    expect(cube.lines[0].gameText).not.toMatch(TEAM_WORDS);
  });

  it('on Rei: no "Helps the team", no "by an ally"; the reason says what the effect does', () => {
    const v = judgeRelic(cube, who('rei'));
    const text = allText(v).join(' | ');
    expect(text).not.toMatch(/Helps the team|helps the team|by an ally|\bally\b|\ballies\b/);
    expect(v.lines[0].reason).toBe("Raises Rei's damage by 15% when a card is Discarded (up to 3 times); that is not this build's job.");
    expect(v.gain!.notes).toEqual(['Excluded from the estimate: the +15% Damage Amount depends on this condition: when a card is Discarded.']);
  });

  it('on a character whose cards Discard, the reason names the tie-in; on Rei (no Discard card) it claims none', () => {
    expect(lineWords(cube.lines[0], { id: 'rossweisse', name: 'Rossweisse' }).tie).toMatch(/^Rossweisse's cards Discard \(.+\), so it can trigger from Rossweisse's own plays$/);
    expect(lineWords(cube.lines[0], { id: 'rei', name: 'Rei' }).tie).toBe('');
  });

  it('scan, every relic x every character: a piece whose lines the game words with no ally / allies / Combatant never gets a team or ally reason', () => {
    const bad: string[] = [];
    for (const ch of gd.characters) {
      const c = who(ch.id);
      if (!c) continue;
      for (const item of relicData.items) {
        if (!item.lines.length || !item.lines.every((l) => !TEAM_WORDS.test(l.gameText ?? l.text))) continue;
        const v = judgeRelic(item, c);
        for (const t of allText(v)) if (/Helps the team|helps the team|not the wearer|\bally\b|\ballies\b/i.test(t)) bad.push(`${ch.id}/${item.id}: ${t}`);
      }
    }
    expect([...new Set(bad)].slice(0, 5)).toEqual([]);
  });
});

describe('item 8: no generic reasons anywhere', () => {
  it('scan, every relic x every character: never "Helps the team." alone and never "it depends on the fight"', () => {
    const bad: string[] = [];
    for (const ch of gd.characters) {
      const c = who(ch.id);
      for (const item of relicData.items) {
        for (const t of allText(judgeRelic(item, c))) {
          if (/^Helps the team\.?$/.test(t.trim()) || /depends on the fight|^Not counted/.test(t)) bad.push(`${ch.id}/${item.id}: ${t}`);
        }
      }
    }
    expect([...new Set(bad)].slice(0, 5)).toEqual([]);
  });

  it('names what the line does, per effect (examples)', () => {
    const rei = { id: 'rei', name: 'Rei' };
    const dice = relic('eq_pub_043'); // +8% Max HP / recover 8% Max HP at the end of battle / -5 Stress to the Combatant with the highest Stress
    expect(lineWords(dice.lines[0], rei).what).toBe('Survivability: +8% Max HP for Rei');
    expect(lineWords(dice.lines[1], rei).what).toBe('Recovery between fights: heals 8% Max HP at the end of battle, if HP is below 50%');
    expect(lineWords(dice.lines[2], rei).what).toBe("Lowers the most-stressed ally's Stress by 5 at the end of the battle, if HP is 50% or higher");
  });

  it('the attribute-card line is short ("Rossweisse is Justice and uses Attack cards (5)"); the full list is the hover title', () => {
    const c = who('rossweisse');
    const piece = relicData.items.find((i) => i.cardFilters.some((f) => f.egoTypes.length) && !!judgeRelic(i, c).reasonTitle);
    expect(piece, 'a piece with an attribute filter that fits Rossweisse').toBeTruthy();
    const j = judgeRelic(piece!, c);
    expect(j.reasons[0]).toMatch(/^Rossweisse is Justice and uses .+ cards.* \(\d+\)\./);
    expect(j.reasons[0]).not.toMatch(/,/);
    expect(j.reasonTitle).toMatch(/cards.*: .+/);
  });
});

describe('item 9: every estimate number is labelled', () => {
  it('"Estimated about +x% damage per <card> hit" with the amount on a ~hit, never a bare "+x%"', () => {
    const v = judgeRelic(relic('eq_ds05_007'), who('rossweisse'));
    expect(v.estimate).toMatch(/^About \+\d+\.\d% damage per Flicker Blade \(Unbound\) hit\./);
  });

  it('scan: every estimate sentence across the pool is labelled (damage, Shield or Heal), and none starts with a bare "Estimated +"', () => {
    const bad: string[] = [];
    for (const id of ['rossweisse', 'renoa', 'anika', 'nia', 'tiphera', 'owen', 'hilde']) {
      for (const item of relicData.items) {
        const e = judgeRelic(item, who(id)).estimate;
        if (e && (/^Estimated [+-]/.test(e) || (/^Estimated/.test(e) && !/^About [+-]\d+\.\d% (damage|Shield|Heal)/.test(e)))) bad.push(`${id}/${item.id}: ${e}`);
      }
    }
    expect([...new Set(bad)].slice(0, 5)).toEqual([]);
  });

  it('the "adds more" comparison carries the peak numbers and the card', () => {
    // Anika's default play style is a support one; this check judges her on her Damage style.
    const c = advisorCharacter('anika', gd.gameTables?.growthGuide?.anika?.validSubstats ?? null, buildRoleOf(gd, { characters: { anika: { playStyle: 'damage' } }, customProfiles: [] } as never, 'anika'), null)!;
    const slots = adviseRelics(c, { chaos: 'all' });
    const alts = slots.flatMap((s) => s.alternatives).filter((a) => a.vsPick);
    expect(alts.length).toBeGreaterThan(0);
    for (const a of alts) {
      expect(a.vsPick!.card).toBeTruthy();
      // The absolute-damage comparison only exists when both estimates are on the same card.
      if (!a.vsPick!.sameCard) expect(a.vsPick!.pickDamage).toBeUndefined();
      expect(a.vsPick!.sameCard).toBe(!!a.vsPick!.altCard && a.vsPick!.altCard === a.vsPick!.card);
      expect(a.vsPick!.pickKit.peak).toBeDefined();
    }
  });
});

describe('item 10 / 11: one AP everywhere, comparisons at peak, Heart of the Jewel in absolute damage', () => {
  it('PEAK_AP is 9 and the advisor counts it for X-cost cards', () => {
    expect(PEAK_AP).toBe(9);
    const g = kitGain(relic('eq_pub_036'), 'rossweisse', 'Rossweisse', 'justice');
    expect(g.inputs?.ap).toBe(PEAK_AP);
    expect(isX(g.card!)).toBe(true);
    // X+1 at 9 AP is 10/9 of the base hit (about +11%), not the 4/3 it would be at 3 AP.
    expect(g.gain).toBeGreaterThan(9);
    expect(g.gain).toBeLessThan(12);
  });

  it('Heart of the Jewel vs Overloaded Power Engine for Rossweisse: compared in absolute damage at the peak', () => {
    const c = who('rossweisse');
    const heart = judgeRelic(relic('eq_pub_036'), c).gain!;
    const ope = judgeRelic(relic('eq_ds05_007'), c).gain!;
    expect(heart.peakDamage).toBeGreaterThan(0);
    expect(ope.peakDamage).toBeGreaterThan(0);
    // The same card, the same baseline: percent and damage agree.
    expect(heart.card!.id).toBe(ope.card!.id);
    expect(heart.baseHit).toBeCloseTo(ope.baseHit!, 6);
    expect(Math.round(heart.peakDamage!)).toBe(Math.round((heart.baseHit! * heart.peak!) / 100));
    // On the reference build the math still prefers Heart (about +10.2% vs +7.8%): the math alone does not pick Overloaded Power Engine; the owner's in-game pick does.
    expect(heart.peakDamage!).toBeGreaterThan(ope.peakDamage!);
  });

  it("Rossweisse accessory: the in-game pick Overloaded Power Engine stays in Chaos 10 (All Chaos worlds now picks by damage)", () => {
    const c = who('rossweisse');
    // 2026-12-12 (damage-first world ranking): 'all' chose Twin Star's Shadow (chaos_02, Pulsating Egg). Round 2f (50 / 200 crit, an 18% damage pool): the pool dilutes every
    // +% Damage Amount piece, so Chaos 10 (Crown of Corruption 6.7 + Overloaded Power Engine 10.0) now has the most total gain: all -> chaos_10 + Overloaded Power Engine.
    const all = adviseRelics(c, { chaos: 'all' });
    expect(all[0].world).toBe('chaos_10');
    expect(all.find((s) => s.slot === 'accessory')!.pick!.item.name).toBe('Overloaded Power Engine');
    expect(adviseRelics(c, { chaos: 'chaos_10' }).find((s) => s.slot === 'accessory')!.pick!.item.id).toBe('eq_ds05_007');
  });

  it('a stacking piece is estimated with its stacks at the maximum on the peak line', () => {
    const g = judgeRelic(relic('eq_ds05_007'), who('rossweisse')).gain!;
    expect(g.inputs?.stacks).toBe(10);
    expect(g.peak!).toBeGreaterThanOrEqual(g.gain);
  });

  it('Rossweisse has an X-cost card, so the AP matters for her', () => {
    expect(kitOf('rossweisse').some(isX)).toBe(true);
  });
});

describe('2026-12-12 (round 2c): damage-first world ranking and no-damage pieces', () => {
  const cad = () => relicData.items.find((i) => i.id === 'eq_g03_008')!; // Crushed Angel Feather
  it("Heidemarie 'all': the world with the most total damage gain (Chaos 8, Key of Sleep +40%) wins; Criticism of Discord is her weapon in Chaos 10", () => {
    clearRelicAdvisorCache();
    const c = who('heidemarie');
    const all = adviseRelics(c, { chaos: 'all' });
    expect(all[0].world).toBe('chaos_08');
    expect(all.find((s) => s.slot === 'weapon')!.pick!.item.name).toBe('Key of Sleep');
    expect(adviseRelics(c, { chaos: 'chaos_10' }).find((s) => s.slot === 'weapon')!.pick!.item.name).toBe('Criticism of Discord');
  });
  it("Crushed Angel Feather is 'utility' (delays the enemies' next action) for damage dealers, never a pick or best in slot", () => {
    clearRelicAdvisorCache();
    for (const id of ['heidemarie', 'rossweisse', 'dahlia']) {
      const c = who(id);
      const v = judgeRelic(cad(), c);
      expect(v.fit, id).toBe('utility');
      expect(v.reasons[0], id).toContain("Utility: delays enemies' next action (raises their Action Count)");
      expect(v.reasons.join(' ')).not.toMatch(/cost|drawback/i);
      for (const chaos of ['all', 'chaos_08']) {
        for (const s of adviseRelics(c, { chaos })) {
          expect(s.pick?.item.id === 'eq_g03_008' && !s.pick?.fallback, `${id} ${chaos} ${s.slot}`).toBe(false);
          expect(s.alternatives.some((a) => a.item.id === 'eq_g03_008'), `${id} ${chaos} alt`).toBe(false);
        }
      }
    }
    const armor = adviseRelics(who('heidemarie'), { chaos: 'chaos_08' }).find((s) => s.slot === 'armor')!;
    expect(armor.pick?.fallback ?? 'none').not.toBe('none'); // no damage piece: the existing fallback state, with no regular pick
  });
  it('the world ranking ignores the in-game pick unless the gains tie', () => {
    // Rossweisse: was Chaos 2 (higher total gain than Chaos 10). Round 2f: Chaos 10 has the higher total gain, so it wins on damage, not on the in-game pick (unchanged by separating element / Extra DMG again).
    clearRelicAdvisorCache();
    const c = who('rossweisse');
    expect(adviseRelics(c, { chaos: 'all' })[0].world).toBe('chaos_10');
    expect(adviseRelics(c, { chaos: 'chaos_10' }).find((s) => s.slot === 'accessory')!.pick!.item.id).toBe('eq_ds05_007');
  });
});
