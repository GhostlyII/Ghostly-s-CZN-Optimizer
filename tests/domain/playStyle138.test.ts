import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, judgeRelic, relicPool, type AdvisorCharacter } from '@/domain/relics/advisor';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { enemyDependent, kitGain, gainText } from '@/domain/relics/kitGain';
import { saveDataFocus } from '@/domain/relics/saveDataFocus';
import { relicData, type RelicItem, type RelicLine } from '@/domain/relics/relics';
import { bundledGameData } from '@/domain/gameData';

// 5.0.138 Phase 1.6: relics must fit the play style. the owner 2026-11-30: one card that gives Shield / Heal is not a play style.
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const validOf = (id: string) => gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null;
const who = (id: string, role: 'dps-atk' | 'support'): AdvisorCharacter => advisorCharacter(id, validOf(id), role)!;
const POOL = relicPool('all');

const survivalLine = (l: RelicLine) => l.kinds.includes('heal') || l.kinds.includes('shield') || /Damage Reduction|\bHeal\b|\bShield\b/i.test(l.text);
/** Real pieces whose every line only keeps the wearer standing (no damage or crit line). A line about enemies (Shield of Repentance: "Vulnerable to enemies that have Shield") is judged as an enemy line first, so it is left out. */
const survivalOnly = relicData.items.filter((i) => !i.sortieOnly && i.lines.length > 0 && i.lines.every((l) => survivalLine(l) && !l.kinds.includes('damage') && !l.kinds.includes('crit') && !enemyDependent(l.text) && !l.stats?.some((s) => s.stat !== 'shieldGain' && s.stat !== 'healAmount')));
const SHIELD_GAIN = relic('eq_p_var_010'); // "+40% Shield Gain Amount", accessory
const HEAL_STAT = relic('eq_g02_006'); // "Increase Heal Amount by 25%", accessory, a Heal-themed support's piece

describe('Phase 1.6: damage dealers are ranked on damage only', () => {
  it('real survival-only pieces are a "no" for a damage dealer whose kit has a Shield or Heal card, and are never the pick', () => {
    const withSurvivalCard = Object.keys(allCharacterPlay()).filter((id) => {
      const c = who(id, 'dps-atk');
      return c.cards.some((k) => k.keywords.some((w) => /shield|heal/i.test(w)));
    });
    expect(withSurvivalCard.length).toBeGreaterThan(0);
    expect(survivalOnly.length).toBeGreaterThan(10);
    for (const id of withSurvivalCard) {
      const c = who(id, 'dps-atk');
      for (const item of survivalOnly) {
        const v = judgeRelic(item, c);
        // A piece with a team line stays a team piece; every other one is a "no" with the role reason.
        if (v.fit === 'team') continue;
        expect(v.fit, `${c.name} / ${item.name}`).toBe('no');
        expect(v.reasons.join(' ')).not.toMatch(/cards use/);
      }
      const picks = adviseRelics(c, { pool: POOL }).map((s) => s.pick?.item.id);
      for (const item of survivalOnly) expect(picks, `${c.name} / ${item.name}`).not.toContain(item.id);
    }
  });

  it('a survival-only piece says why: it keeps the wearer standing and damage dealers are ranked on damage', () => {
    const v = judgeRelic(SHIELD_GAIN, who('tressa', 'dps-atk'));
    expect(v.fit).toBe('no');
    expect(v.reasons).toEqual([expect.stringMatching(/^.+; it keeps Tressa standing, and a damage dealer's pieces are ranked on damage\.$/)]); // 2026-12-12: the reason names what the line does first (item 8)
  });

  it('a piece with a Shield line plus a real stat line is judged on the stat line', () => {
    const base = relic('eq_pub_038'); // Criticism of Discord: +18% Attack
    const both: RelicItem = {
      ...base,
      id: 'test_shield_and_atk',
      cardFilters: [],
      lines: [
        { text: 'At the start of the turn, gain 40% Fixed Shield', scope: 'self', kinds: ['shield'], keywords: [], structuredTargets: [] },
        { text: '+18% Attack', scope: 'self', kinds: ['stat'], keywords: [], structuredTargets: [], stats: [{ stat: 'atkPct', value: 18 }], statsOnly: true },
      ],
    };
    const v = judgeRelic(both, who('tressa', 'dps-atk'));
    expect(v.fit).toBe('fits');
    expect(v.lines[0].fit).toBe('no');
    expect(v.lines[1].fit).toBe('fits');
  });

  it('kitGain for a damage dealer on a pure Shield Gain piece is 0, not on a Shield or Heal row, and the text never names them', () => {
    for (const id of ['tressa', 'amir', 'maribell']) {
      const c = who(id, 'dps-atk');
      const g = kitGain(SHIELD_GAIN, id, c.name, c.attribute, false);
      expect(g.gain).toBe(0);
      expect(g.row).not.toBe('shield');
      expect(g.row).not.toBe('heal');
      expect(gainText(g) ?? '').not.toMatch(/Shield|Heal/);
    }
  });

  it('no line reason, for any character and any piece, rests on "cards use Shield / Heal" or the game\'s shield / heal tags', () => {
    const bad = /cards use [^.]*(Shield|Heal)|is one of the game's tags/;
    const hits: string[] = [];
    let judged = 0;
    for (const id of Object.keys(allCharacterPlay())) {
      for (const role of ['dps-atk', 'support'] as const) {
        const c = who(id, role);
        for (const item of POOL) {
          const v = judgeRelic(item, c);
          judged++;
          for (const l of v.lines) if (bad.test(l.reason)) hits.push(`${c.name} / ${item.name}: ${l.reason}`);
          for (const r of v.reasons) if (bad.test(r)) hits.push(`${c.name} / ${item.name}: ${r}`);
        }
      }
    }
    expect(judged).toBeGreaterThan(5000);
    expect(hits).toEqual([]);
  });
});

describe('Phase 1.6: supports and Save Data themes', () => {
  it('a Heal-themed support: a heal line gets the theme reason, and the heal piece outranks an otherwise equal shield piece', () => {
    const mika = who('mika', 'support');
    expect(saveDataFocus('mika').themes).toContain('Heal');
    const heal = judgeRelic(HEAL_STAT, mika);
    expect(heal.lines[0].reason).toBe("Fits Mika's Heal play (the game's Save Data themes).");
    // The theme tie-break comes right after basis and BEFORE the estimated gain (spec 1.6). Nature's Gift (Heal 40%, themed) has a gain of 0 for
    // Mika; Corrupted Core (+15% Defense, 20% Shield Retention) has a higher gain but no theme. Equal fit and basis, so only the theme can put
    // Nature's Gift first: deleting the `themed` comparison in compareSupport makes this test fail.
    const themedLow = relic('eq_p_var_008');
    const plainHigh = relic('eq_dll_009');
    const t = judgeRelic(themedLow, mika);
    const p = judgeRelic(plainHigh, mika);
    expect(t.themed).toBe(true);
    expect(p.themed).toBeFalsy();
    expect(p.fit).toBe(t.fit);
    expect(p.basis).toBe(t.basis);
    expect(p.gain!.gain).toBeGreaterThan(t.gain!.gain + 1);
    expect(p.lines[0].reason).toBe('Survivability: +15% Defense for Mika.');
    const pick = adviseRelics(mika, { pool: [plainHigh, themedLow] }).find((a) => a.slot === 'accessory')!.pick!;
    expect(pick.item.id).toBe(themedLow.id);
    // Without the themed piece the higher-gain piece is the pick.
    expect(adviseRelics(mika, { pool: [plainHigh] }).find((a) => a.slot === 'accessory')!.pick!.item.id).toBe(plainHigh.id);
  });

  it('a support without a matching theme keeps the role reason', () => {
    const cassius = who('cassius', 'support');
    expect(saveDataFocus('cassius').themes.some((t) => /Heal|Defense/i.test(t))).toBe(false);
    const v = judgeRelic(HEAL_STAT, cassius);
    expect(v.lines[0].reason).toBe("Raises Cassius's Heal Amount by 25%. Cassius's cards Heal or Recover (Mana Field), so it can trigger from Cassius's own plays.");
    expect(v.themed).toBeFalsy();
  });

  it('a support whose Save Data focus card shields or heals is estimated on that card, and the text names it', () => {
    const mika = who('mika', 'support');
    const focus = saveDataFocus('mika').cards[0];
    expect(focus.name).toBe('Source of Water');
    const g = kitGain(HEAL_STAT, 'mika', mika.name, mika.attribute, true);
    expect(g.supportFocus?.id).toBe(focus.id);
    expect(g.row).toBe('heal');
    expect(g.gain).toBeGreaterThan(0);
    expect(gainText(g)).toContain('Source of Water');
    expect(gainText(g)).toMatch(/Save Data/);
  });

  it('a focus card that only draws (Adelheid Protect Us, Nia Adagio) is never named; Nia is measured on her own Heal card', () => {
    // Their focus cards draw or discard; the Shield / Heal row used to fall back to the kit's best card, which then got named as the focus card.
    const adel = who('adelheid', 'support');
    const ga = kitGain(SHIELD_GAIN, 'adelheid', adel.name, adel.attribute, true);
    expect(ga.supportFocus).toBeFalsy();
    expect(ga.row).toBe('shield');
    expect(gainText(ga)).not.toMatch(/Protect Us|Save Data/);
    const nia = who('nia', 'support');
    const gn = kitGain(HEAL_STAT, 'nia', nia.name, nia.attribute, true);
    expect(gn.supportFocus).toBeFalsy();
    expect(gn.gain).toBeGreaterThan(0);
    expect(gainText(gn)).not.toMatch(/Adagio|G Chord|Save Data/);
  });

  it('Tiphera: her focus card Quantum Seed heals, so the Heal row is used (not the kit\'s Shield fallback)', () => {
    const t = who('tiphera', 'support');
    const seed = saveDataFocus('tiphera').cards[0];
    expect(seed.effects.some((e) => e.kind === 'heal' && !e.status)).toBe(true);
    expect(seed.effects.some((e) => e.kind === 'shield')).toBe(false);
    const g = kitGain(HEAL_STAT, 'tiphera', t.name, t.attribute, true);
    expect(g.supportFocus?.id).toBe(seed.id);
    expect(g.row).toBe('heal');
    expect(gainText(g)).toContain('Heal from the Save Data card Quantum Seed');
    expect(gainText(g)).not.toContain('Shield of');
  });
});

describe('Phase 1.6: a line with a character stat and a survival part', () => {
  it('Corrupted Core (+15% Defense, 20% Shield Retention) is judged on its Defense for a Defense scaler, never the survival "no"', () => {
    const core = relic('eq_dll_009');
    const amir = advisorCharacter('amir', validOf('amir'), 'dps-def')!;
    const v = judgeRelic(core, amir);
    expect(v.lines[0].rule).toBe('R3');
    expect(v.lines[0].reason).not.toMatch(/^Keeps/);
    expect(v.fit).toBe('fits');
    // 5.0.141 (changed pin, same verdict): the reason is the plain sentence naming the DEF-scaling type and the piece's Defense.
    expect(v.lines[0].reason).toMatch(/^Defense adds about/);
    // A pure Shield Gain piece (no character stat) stays a no for the same character.
    expect(judgeRelic(SHIELD_GAIN, amir).fit).toBe('no');
  });
});
