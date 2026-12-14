import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import {
  matchSetScrolling,
  matchSetTitle,
  matchStatLabel,
  parseFragmentScreen,
  parseValue,
  rarityFromColor,
  type FragmentScreenRead,
} from '@/domain/ocr/fragmentScreen';

const gd = bundledGameData();
const ORANGE: [number, number, number] = [0xff, 0x96, 0x00];
const BLUE: [number, number, number] = [0x33, 0xa0, 0xf3];

const rows = (...pairs: [string, string][]) => pairs.map(([label, value]) => ({ label, value }));

// Text exactly as tesseract read it from the player's 2560x1440 storage screenshots (typos included).
const READS: Record<string, FragmentScreenRead> = {
  tetraIdeal: {
    title: "Tetra's Authority Ideal",
    numeral: 'IV',
    level: '+5',
    rarityColor: ORANGE,
    rows: rows(['Critical Chance', '+27.0%'], ['Critical Damage +2', '+10.5%'], ['Attack', '+5'], ['Ego Recovery +1', '+10'], ['Extra Damage +1', '+6%']),
  },
  tetraDenial: {
    title: "Tetra's Authority Denial",
    numeral: 'III',
    level: '+5',
    rarityColor: ORANGE,
    rows: rows(['Health', '+37'], ['Health', '0.8%'], ['Defense +3', '4.2%'], ['Defense +1', '+8'], ['Attack', '+5']),
  },
  sethImagination: {
    title: "Seth's Scarab Imaaination",
    numeral: 'VI',
    level: '+5',
    rarityColor: ORANGE,
    rows: rows(['Defense', '25%'], ['Health +2', '2.9%'], ['Extra Damage +1', '+5.8%'], ['Damage over time +1', '+6%'], ['Attack', '0.9%']),
  },
  bulletAnomaly: {
    title: 'Bullet of Order Anomalv',
    numeral: 'IV',
    level: '+3',
    rarityColor: BLUE,
    rows: rows(['Attack', '14%'], ['Damage over time', '+2.2%'], ['Extra Damage', '+2.2%'], ['Defense +1', '1.5%'], ['Defense', '+4']),
  },
  starlightShock: {
    title: 'Starlight and Dreams Shock',
    numeral: '',
    level: '+0',
    rarityColor: ORANGE,
    rows: rows(['Attack', '+12'], ['Damage over time', '+2.7%'], ['Ego Recovery', '+5'], ['Critical Chance', '+1.4%'], ['et Effect', '']),
  },
};

describe('fragment pop-up reader', () => {
  it('reads every storage screenshot into the right fragment', () => {
    const r = Object.fromEntries(Object.entries(READS).map(([k, v]) => [k, parseFragmentScreen(gd, v)]));
    for (const [k, res] of Object.entries(r)) expect(res.problems, k).toEqual([]);

    expect(r.tetraIdeal.draft).toEqual({
      slot: 'ideal',
      setId: 'tetras-authority',
      rarity: 'legendary',
      level: 5,
      mainStat: { stat: 'critRate', value: 27 },
      substats: [
        { stat: 'critDmg', value: 10.5, rolls: 3 },
        { stat: 'atkFlat', value: 5, rolls: 1 },
        { stat: 'egoRecovery', value: 10, rolls: 2 },
        { stat: 'extraDmg', value: 6, rolls: 2 },
      ],
    });
    expect(r.tetraDenial.draft?.slot).toBe('denial');
    expect(r.tetraDenial.draft?.substats.map((s) => s.stat)).toEqual(['hpPct', 'defPct', 'defFlat', 'atkFlat']);
    expect(r.sethImagination.draft).toMatchObject({ slot: 'imagination', setId: 'seths-scarab', mainStat: { stat: 'defPct', value: 25 } });
    expect(r.bulletAnomaly.draft).toMatchObject({ slot: 'ideal', rarity: 'rare', level: 3, mainStat: { stat: 'atkPct', value: 14 } });
    expect(r.bulletAnomaly.pieceName).toBe('Anomalv');
    expect(r.starlightShock.draft).toMatchObject({ slot: 'shock', level: 0, mainStat: { stat: 'atkFlat', value: 12 } });
    expect(r.starlightShock.draft?.substats).toHaveLength(3);
  });

  it('repairs a dropped decimal point only when the roll tables leave one reading', () => {
    const read = { ...READS.sethImagination, rows: rows(['Defense', '25%'], ['Health +2', '29%'], ['Extra Damage +1', '+5.8%'], ['Damage over time +1', '+6%'], ['Attack', '0.9%']) };
    const res = parseFragmentScreen(gd, read);
    expect(res.ok).toBe(true);
    expect(res.draft?.substats[0]).toEqual({ stat: 'hpPct', value: 2.9, rolls: 3 });
    expect(res.corrections).toHaveLength(1);
  });

  it('takes an unreadable level from the roll marks and stops at the "Set Effect" heading', () => {
    const res = parseFragmentScreen(gd, {
      ...READS.starlightShock,
      level: '+',
      rows: rows(['Attack', '+12'], ['Damage over time', '+2.7%'], ['Ego Recovery', '+5'], ['Critical Chance', '+1.4%'], ['et Effect', '4']),
    });
    expect(res.problems).toEqual([]);
    expect(res.draft?.level).toBe(0);
    expect(res.draft?.substats).toHaveLength(3);
    expect(res.corrections.join(' ')).toMatch(/roll marks/);
    const maxed = parseFragmentScreen(gd, { ...READS.tetraIdeal, level: '' });
    expect(maxed.draft?.level).toBe(5);
  });

  it('flags readings that do not add up instead of trusting them', () => {
    // "+2" misread as "+1": the roll marks no longer add up to 8.
    const wrongMarks = parseFragmentScreen(gd, { ...READS.tetraIdeal, rows: rows(['Critical Chance', '+27.0%'], ['Critical Damage +1', '+10.5%'], ['Attack', '+5'], ['Ego Recovery +1', '+10'], ['Extra Damage +1', '+6%']) });
    expect(wrongMarks.ok).toBe(false);
    expect(wrongMarks.problems.join(' ')).toMatch(/add up to 7 rolls/);
    // A value impossible for its roll count ("+70" Ego Recovery from 2 rolls).
    const badValue = parseFragmentScreen(gd, { ...READS.tetraIdeal, rows: rows(['Critical Chance', '+27.0%'], ['Critical Damage +2', '+10.5%'], ['Attack', '+5'], ['Ego Recovery +1', '+70'], ['Extra Damage +1', '+6%']) });
    expect(badValue.ok).toBe(false);
    // Grey badge (not a pop-up) and unreadable title.
    const notPopup = parseFragmentScreen(gd, { ...READS.tetraIdeal, title: '', rarityColor: [200, 200, 200] });
    expect(notPopup.draft).toBeNull();
    expect(notPopup.problems.length).toBeGreaterThanOrEqual(2);
    // Ambiguous ATK% main stat with no numeral and no slot word in the title.
    const noSlot = parseFragmentScreen(gd, { ...READS.bulletAnomaly, numeral: '' });
    expect(noSlot.draft).toBeNull();
    expect(noSlot.problems.join(' ')).toMatch(/which slot/);
    // Badge misread ("IV" as "V"): it now contradicts the title's slot word, so nothing is guessed.
    const misread = parseFragmentScreen(gd, { ...READS.tetraIdeal, numeral: 'V' });
    expect(misread.draft).toBeNull();
    expect(misread.problems.join(' ')).toMatch(/clues disagree/);
    // A badge that contradicts a flat main stat is flagged too.
    expect(parseFragmentScreen(gd, { ...READS.tetraDenial, numeral: 'II' }).problems.join(' ')).toMatch(/clues disagree/);
  });

  it('matches names and values despite small OCR slips', () => {
    expect(matchStatLabel('Critical Chanoe')).toBe('critRate');
    expect(matchStatLabel('Damage over tirne')).toBe('dotDmg');
    expect(matchStatLabel('Set Effect')).toBeNull();
    expect(matchSetTitle(gd, "Tetra's Authority Ideal")).toEqual({ setId: 'tetras-authority', rest: 'Ideal' });
    expect(matchSetTitle(gd, 'Bullet of Order Anomaly')?.setId).toBe('bullet-of-order');
    expect(matchSetTitle(gd, 'Something Else Entirely')).toBeNull();
    expect(parseValue('+27.0%')).toEqual({ value: 27, pct: true });
    expect(parseValue('+5')).toEqual({ value: 5, pct: false });
    expect(parseValue('4+2')).toBeNull();
    expect(rarityFromColor(gd, ORANGE)).toBe('legendary');
    expect(rarityFromColor(gd, BLUE)).toBe('rare');
    expect(rarityFromColor(gd, [240, 240, 240])).toBeNull();
  });
});

describe('a title that scrolls on the Upgrade screen (the owner, 2026-11-22; texts from the app log)', () => {
  it.each(['volution Suppression Battlefie', 'yression Battlefield Evolution', '1 Evolution Suppression Battle', 'ution Suppression Battlefield E', 'Battlefield Evolution Suppression'])('finds Battlefield Evolution in "%s"', (title) => {
    expect(matchSetScrolling(gd, title)).toBe('battlefield-evolution');
  });

  it('finds other sets in any slice of their loop, and none in text that is not a loop', () => {
    expect(matchSetScrolling(gd, "uthority Ideal Tetra's Autho")).toBe('tetras-authority');
    expect(matchSetScrolling(gd, 'ey Denial Healers Journ')).toBe('healers-journey');
    expect(matchSetScrolling(gd, 'something quite different here')).toBeNull();
    expect(matchSetScrolling(gd, 'short')).toBeNull();
  });

  it('reads the logged Upgrade pop-up of a Battlefield Evolution piece once the set comes from the scrolled title', () => {
    const r = parseFragmentScreen(gd, {
      title: 'volution Suppression Battlefie',
      scrollingTitle: true,
      numeral: 'II',
      level: '+1',
      rarityColor: ORANGE,
      rows: rows(['Defense', '+14'], ['Health', '0.8%'], ['Health', '+12'], ['Extra Damage', '+3.3%'], ['Attack', '+6']),
    });
    expect(r.problems.join(' ')).not.toMatch(/Could not recognize the set/);
    expect(r.draft?.setId).toBe('battlefield-evolution');
    expect(r.corrections.join(' ')).toMatch(/scrolling/);
  });

  it('does not use the loop for a title that is merely cut off (the Storage pop-up): that stays unknown without the Set Effect box', () => {
    const cut = parseFragmentScreen(gd, { title: 'volution Suppression Battlefie', numeral: 'II', level: '+1', rarityColor: ORANGE, rows: rows(['Defense', '+14'], ['Health', '0.8%'], ['Health', '+12'], ['Extra Damage', '+3.3%'], ['Attack', '+6']) });
    expect(cut.draft).toBeNull();
    expect(cut.problems.join(' ')).toMatch(/Could not recognize the set/);
  });
});
