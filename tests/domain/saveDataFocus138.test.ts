import { describe, expect, it } from 'vitest';
import { advisorCharacter, judgeRelic, type AdvisorCharacter } from '@/domain/relics/advisor';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { kitGain } from '@/domain/relics/kitGain';
import { damagingFocusCards, parseSaveDataTitle, saveDataFocus } from '@/domain/relics/saveDataFocus';
import { relicData, type RelicItem } from '@/domain/relics/relics';
import gameTables from '@data/game/game-tables.json';

const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const dps = (id: string): AdvisorCharacter => advisorCharacter(id, recs[id]?.substats ?? null, 'dps-atk')!;
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const names = (id: string) => saveDataFocus(id).cards.map((c) => c.name);

describe('the game\'s Save Data focus cards and themes', () => {
  it('reads the card names and the theme words out of the titles', () => {
    expect(parseSaveDataTitle('[Shadow Dagger]-specialized Save Data')).toEqual({ names: ['Shadow Dagger'], theme: '' });
    expect(parseSaveDataTitle('[Opening Found] Extra Attack-specialized Save Data')).toEqual({ names: ['Opening Found'], theme: 'Extra Attack' });
    expect(parseSaveDataTitle('Agony Infliction-specialized Save Data')).toEqual({ names: [], theme: 'Agony Infliction' });
    expect(parseSaveDataTitle('[Repose] Draw and AP Save Data')).toEqual({ names: ['Repose'], theme: 'Draw and AP' });
    expect(parseSaveDataTitle('[Flower of Devoured Fate] [Dirge Bullet]-specialized Save Data').names).toEqual(['Flower of Devoured Fate', 'Dirge Bullet']);
  });

  it('matches the focus cards to each kit by exact name', () => {
    expect(names('tressa')).toEqual(['Shadow Dagger']);
    expect(names('owen')).toEqual(['Wind Slash', 'Wind Charge', 'Break Armor']);
    expect(names('rossweisse')).toEqual(['Flicker Blade (Unbound)']);
    expect(damagingFocusCards('tressa').map((c) => c.cost)).toEqual([0]);
    expect(saveDataFocus('beryl').themes).toEqual(expect.arrayContaining(['Extra Attack']));
  });

  it('lists the names no kit card has, so a data change surfaces (expected small)', () => {
    const unmatched = Object.keys(allCharacterPlay()).flatMap((id) => saveDataFocus(id).unmatched.map((n) => `${id}: ${n}`)).sort();
    // Names the game's Save Data writes that the card data spells differently ("Void Verdict" / "Hollow Verdict") or does not have.
    expect(unmatched).toEqual(['arabella: Void Verdict', 'fei: Blaze Arts: Chaos', 'orlea: Softie', 'orlea: Sturdie']);
  });

  it('Tressa: RFS-17 fits and its gain is made on Shadow Dagger (a 0-cost Attack Save Data card)', () => {
    const v = judgeRelic(relic('eq_pub_003'), dps('tressa'));
    expect(v.fit).toBe('fits');
    expect(v.gain!.card!.name).toBe('Shadow Dagger');
    expect(v.estimate).toMatch(/^About \+\d+\.\d% damage per Shadow Dagger hit/);
  });

  it('a piece that reaches only a card the Save Data does not build around is partial, with the reason', () => {
    const v = judgeRelic(relic('eq_pub_003'), dps('luke'));
    expect(v.fit).toBe('partial');
    expect(v.reasons).toEqual([expect.stringMatching(/^Only helps .+, which the game's Save Data for Luke does not build around\.$/)]);
  });

  it('the dps gain is the average over the damaging focus cards, with the best named in the text', () => {
    const g = kitGain(relic('eq_pub_038'), 'owen', 'Owen', 'order');
    expect(g.focus!.count).toBe(damagingFocusCards('owen').length);
    expect(g.focus!.count).toBeGreaterThan(1);
    expect(g.gain).toBeCloseTo(g.focus!.average, 9);
    expect(g.focus!.best.gain).toBeGreaterThanOrEqual(g.gain);
    const text = judgeRelic(relic('eq_pub_038'), dps('owen')).estimate!;
    expect(text).toMatch(/^About \+\d+\.\d% average damage across the Save Data cards\.$/); // Changed round 3b: was "(generic build: 50% Crit Chance, 200% Crit Damage)"; this piece applies no crit effect
  });

  it('Beryl (Extra Attack theme): an Extra Attack piece gets the theme reason', () => {
    const piece = relicData.items.find((i) => i.name === 'Second Method')!;
    const beryl = dps('beryl');
    const line = judgeRelic({ ...piece, id: 'x-extra', cardFilters: [], effects: [], lines: [{ text: 'Gives an Extra Attack after each card', scope: 'self', kinds: [], keywords: [], structuredTargets: [] }] } as unknown as RelicItem, beryl).lines[0];
    expect(line).toMatchObject({ fit: 'fits', rule: 'R4', reason: "Fits Beryl's Extra Attack play (the game's Save Data themes)." });
    // a character whose Save Data names no Extra Attack theme gets no such reason
    const rin = judgeRelic({ ...piece, id: 'x-extra', cardFilters: [], effects: [], lines: [{ text: 'Gives an Extra Attack after each card', scope: 'self', kinds: [], keywords: [], structuredTargets: [] }] } as unknown as RelicItem, dps('rin')).lines[0];
    // 5.0.139: the plain R4 reason now names the Save Data themes too, so the check is the themed flag, not the words.
    expect(rin.themed).toBeFalsy();
    expect(rin.reason).not.toMatch(/^Fits /);
  });

  it('a Weakness Attack theme (Luke) counts Weakness effects in the ranked gain without the switch', () => {
    const needle = relic('eq_g05_003');
    expect(saveDataFocus('luke').themes).toContain('Weakness Attack');
    const luke = kitGain(needle, 'luke', 'Luke', 'justice');
    const renoa = kitGain(needle, 'renoa', 'Renoa', 'passion');
    expect(luke.notes[0]).toMatch(/^Counted because Luke's Save Data cards focus on Weakness Attacks\./);
    expect(renoa.notes[0]).toMatch(/^Excluded from the estimate: the \+\d+% Damage Amount depends on enemies weak to Passion\./);
    expect(luke.gain).toBeGreaterThan(renoa.gain + 20);
  });
});
