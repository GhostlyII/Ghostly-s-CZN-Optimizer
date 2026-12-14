import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { AFFINITY, SLOT_PANEL, detailsRequest, fragmentListRequest, readAffinityLevel, slotPanelRequest } from '@/domain/ocr/characterScreens';
import { parseFragmentScreen, type FragmentScreenRead, type ScreenReadReply } from '@/domain/ocr/fragmentScreen';

/** OCR Stage 1b (2026-11-21): the two weak signals from the Stage 0 baseline get a second signal; a doubt stays unknown. */
const gd = bundledGameData();
const reply = (texts: Record<string, string>): ScreenReadReply => ({ width: 2560, height: 1440, texts, confidence: {}, colors: {}, bitmaps: {}, ms: 1 }) as unknown as ScreenReadReply;

describe('Affinity heart number: two reads must agree', () => {
  it('reads the level only when both reads give the same whole number', () => {
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '25' }))).toBe(25);
    expect(readAffinityLevel(reply({ heartNum: ' 1 5', heartNum2: '15' }))).toBe(15);
    // Measured at 1920: the first read gives 45 for a 15, the tight one 1 (in range): never trusted.
    expect(readAffinityLevel(reply({ heartNum: '45', heartNum2: '1' }))).toBeNull();
    // run 2: Rin's 25 at 1920 read 29 by the zoom-3 crop; the third read breaks the tie only for a 5/9 slip
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '29', heartNum3: '25' }))).toBe(25);
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '29', heartNum3: '29' }))).toBe(29);
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '29', heartNum3: '27' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '29' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '45', heartNum2: '15', heartNum3: '15' }))).toBeNull(); // not a 5/9 slip: still unknown
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '29', heartNum3: '' }))).toBeNull();
    // an empty read says nothing (Tiphera at 1280: wide crop empty, tight crops 33); one read alone is never enough
    expect(readAffinityLevel(reply({ heartNum: '', heartNum2: '33', heartNum3: '33' }))).toBe(33);
    expect(readAffinityLevel(reply({ heartNum: '33', heartNum2: '', heartNum3: '33' }))).toBe(33);
    expect(readAffinityLevel(reply({ heartNum: '', heartNum2: '33', heartNum3: '' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '', heartNum2: '33', heartNum3: '38' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '33', heartNum2: '33', heartNum3: '38' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '25', heartNum2: '25', heartNum3: '29' }))).toBe(25);
    expect(readAffinityLevel(reply({ heartNum: '+33', heartNum2: '33', heartNum3: '33' }))).toBeNull();
    // Measured at 1600: the first read is empty for a 19.
    expect(readAffinityLevel(reply({ heartNum: '', heartNum2: '19' }))).toBeNull();
    // An older reply with only one read is unknown, not guessed.
    expect(readAffinityLevel(reply({ heartNum: '16' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '45', heartNum2: '45' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '0', heartNum2: '0' }))).toBeNull();
    expect(readAffinityLevel(reply({ heartNum: '+15', heartNum2: '15' }))).toBeNull();
  });

  it('asks the reader for the second read as a tighter crop at zoom 3', () => {
    const regions = detailsRequest().regions;
    expect(regions.find((r) => r.key === 'heartNum')).toMatchObject({ rect: AFFINITY.number, mode: 'level' });
    expect(regions.find((r) => r.key === 'heartNum')).not.toHaveProperty('fallback');
    expect(regions.find((r) => r.key === 'heartNum2')).toMatchObject({ rect: AFFINITY.numberSecond, mode: 'level', zoom: 3 });
  });
});

describe('Upgrade level badge against the roll marks', () => {
  const ORANGE: [number, number, number] = [0xff, 0x96, 0x00];
  const rows = (...pairs: [string, string][]) => pairs.map(([label, value]) => ({ label, value }));
  // A +0 Legendary Shock: three sub-stats, no "+N" marks, Attack 12.
  const base: FragmentScreenRead = {
    title: 'Starlight and Dreams Shock',
    numeral: '',
    level: '+0',
    rarityColor: ORANGE,
    rows: rows(['Attack', '+12'], ['Damage over time', '+2.7%'], ['Ego Recovery', '+5'], ['Critical Chance', '+1.4%'], ['et Effect', '']),
  };

  it('keeps a badge that fits the marks, and lets the main stat overrule a contradicting badge', () => {
    expect(parseFragmentScreen(gd, base).draft?.level).toBe(0);
    const wrongBadge = parseFragmentScreen(gd, { ...base, level: '+2' });
    expect(wrongBadge.draft?.level).toBe(0);
    expect(wrongBadge.corrections.join(' ')).toMatch(/roll marks/);
  });

  it('is unknown when badge and marks disagree and the main stat fits neither', () => {
    const res = parseFragmentScreen(gd, { ...base, level: '+2', rows: rows(['Attack', '+13'], ['Damage over time', '+2.7%'], ['Ego Recovery', '+5'], ['Critical Chance', '+1.4%'], ['et Effect', '']) });
    expect(res.draft).toBeNull();
    expect(res.problems.join(' ')).toMatch(/badge reads \+2 but the sub-stat roll marks give \+0/);
  });

  it('treats a badge above the maximum (a +4 read as 7 at 1280) as unread, so the marks decide', () => {
    const res = parseFragmentScreen(gd, { ...base, level: '7' });
    expect(res.draft?.level).toBe(0);
  });
});

describe('Set Effect box as the second signal for the set (long titles are cut off)', () => {
  const ORANGE: [number, number, number] = [0xff, 0x96, 0x00];
  const rows = (...pairs: [string, string][]) => pairs.map(([label, value]) => ({ label, value }));
  // Fixture 206 (Cassius' Snowflake Suppression at 1280x720): the title arrives cut off at the left.
  const snow: FragmentScreenRead = {
    title: 'vflake of Our First Meeting Su',
    setEffect: 'Snowflake of Our First Meeting (4)',
    numeral: 'II',
    level: '+5',
    rarityColor: ORANGE,
    rows: rows(['Defense', '+22'], ['Damage over time +1', '+6.6%'], ['Health', '1.1%'], ['Defense +2', '2.9%'], ['Health +1', '+21']),
  };

  it('asks for the box in the slot panel and fragment list requests', () => {
    for (const req of [slotPanelRequest(), fragmentListRequest()]) expect(req.regions.find((r) => r.key === 'pset')).toMatchObject({ rect: SLOT_PANEL.setEffect, mode: 'text' });
  });

  it('uses the box when the title cannot be matched, and says so', () => {
    const res = parseFragmentScreen(gd, snow);
    expect(res.problems).toEqual([]);
    expect(res.draft).toMatchObject({ setId: 'snowflake-of-our-first-meeting', slot: 'suppression', level: 5, rarity: 'legendary' });
    expect(res.corrections.join(' ')).toMatch(/Set Effect box/);
    // A stray icon letter in front of the name is tolerated.
    expect(parseFragmentScreen(gd, { ...snow, setEffect: 'O Snowflake of Our First Meeting (4)' }).draft?.setId).toBe('snowflake-of-our-first-meeting');
  });

  it('is unknown when the title and the box name different sets, and when neither can be matched', () => {
    const clash = parseFragmentScreen(gd, { ...snow, title: 'Black Wing Suppression' });
    expect(clash.draft).toBeNull();
    expect(clash.problems.join(' ')).toMatch(/Set Effect box reads/);
    expect(parseFragmentScreen(gd, { ...snow, setEffect: '' }).draft).toBeNull();
    expect(parseFragmentScreen(gd, { ...snow, setEffect: 'xq (2)' }).draft).toBeNull();
  });

  it('keeps a good title when the box is unreadable or absent (older replies)', () => {
    const good = { ...snow, title: 'Snowflake of Our First Meeting Suppression' };
    expect(parseFragmentScreen(gd, { ...good, setEffect: 'zzzz' }).draft?.setId).toBe('snowflake-of-our-first-meeting');
    const { setEffect: _drop, ...older } = good;
    expect(parseFragmentScreen(gd, older).draft?.setId).toBe('snowflake-of-our-first-meeting');
  });
});
