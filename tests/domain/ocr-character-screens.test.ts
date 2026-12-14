import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import {
  detailsRequest,
  detailsView,
  filledListCells,
  filledSlots,
  filterActive,
  filterPanelOpen,
  fragmentListRequest,
  fragmentListOrSwapRequest,
  readSwapConfirm,
  nextPortraitClick,
  panelButton,
  readListPanel,
  readSlotPanel,
  readStatsTab,
  readAffinityLevel,
  partnersRequest,
  readPartnersTab,
  selectedPortraitY,
  slotPanelRequest,
  matchSetName,
  readFilterSets,
  readSetCards,
  setDialogOpen,
  setDialogRequest,
  setFilterPanelRequest,
  setNamesRequest,
  readListPanelAnySlot,
} from '@/domain/ocr/characterScreens';
import { fragmentReadFromReply, looksLikePopup, parseFragmentScreen, STORAGE_LAYOUT, UPGRADE_LAYOUT, upgradeReadRequest, upgradeScreen, storageMarkRequest, trashMarked, trashUnmarked, type ScreenReadReply, type ScreenReadRequest } from '@/domain/ocr/fragmentScreen';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * The equipment pass's screens (character Details → Stats / Memory Fragments / slot panel), read by
 * the real reader on the owner's 2560x1440 screenshots. Opt-in like ocr-screenshots.test.ts:
 * `npm run test:screens`, or set CZNO_SCREENSHOTS_DIR.
 */
const dir = screenshotsDir;

function readAll(request: ScreenReadRequest, files: string[], resizeWidth?: number): Record<string, ScreenReadReply & { ms: number }> {
  return runReader(request, files.map((f) => join(dir!, f)).filter(existsSync), resizeWidth);
}

describe.skipIf(!dir)('equipment pass screens on saved screenshots', () => {
  it.each([
    ['as captured', undefined],
    ['2560x1440', 2560],
  ])('reads the Affinity level on the heart and the Partners tab (2026-10-25 screens) %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const stats = readAll(detailsRequest(), [shot(150), shot(152), shot(151), shot(153)], resizeWidth);
    expect(readAffinityLevel(stats[shot(150)])).toBe(25);
    expect(readAffinityLevel(stats[shot(152)])).toBe(16);
    expect(detailsView(stats[shot(150)])).toBe('stats-tab');
    // The Partners tab is told apart from the Stats tab (both have a "Lv." line).
    expect(detailsView(stats[shot(151)])).toBe('partners-tab');
    expect(detailsView(stats[shot(153)])).toBe('partners-tab');
    const p = readAll(partnersRequest(), [shot(148), shot(149), shot(151), shot(153), shot(155)], resizeWidth);
    console.log(Object.fromEntries(Object.entries(p).map(([k, v]) => [k.slice(0, 3), readPartnersTab(gd, v)])));
    expect(readPartnersTab(gd, p[shot(151)])).toMatchObject({ partnerId: 'lillian', level: 40, promotion: 3, ego: 0 });
    expect(readPartnersTab(gd, p[shot(155)])).toMatchObject({ partnerId: 'arwen', level: 50, promotion: 4, ego: 3 });
    expect(readPartnersTab(gd, p[shot(148)])).toMatchObject({ partnerId: 'clara', level: 60, promotion: 5, ego: 0 });
    // The stats dropdown open: the passive line sits lower.
    expect(readPartnersTab(gd, p[shot(149)])).toMatchObject({ partnerId: 'clara', level: 60, promotion: 5, ego: 0 });
    expect(readPartnersTab(gd, p[shot(153)]).partnerId).toBeNull();
  }, 300000);

  it.each([
    ['1600x900 (as captured)', undefined],
    ['2560x1440', 2560],
  ])('reads the Upgrade screen from +0 to MAX (2026-10-25) at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const S = (stat: string, value: number) => ({ stat, value });
    const expected: [number, string, number, ReturnType<typeof S>, ReturnType<typeof S>[], 'upgrade' | 'max'][] = [
      [171, 'starlight-and-dreams', 1, S('defFlat', 14), [S('hpPct', 0.9), S('atkFlat', 8), S('hpFlat', 10), S('extraDmg', 3)], 'upgrade'],
      [172, 'starlight-and-dreams', 2, S('defFlat', 16), [S('hpPct', 0.9), S('atkFlat', 8), S('hpFlat', 10), S('extraDmg', 6.4)], 'upgrade'],
      [174, 'prelude-to-a-hero', 0, S('atkFlat', 12), [S('atkPct', 1), S('critDmg', 3.8), S('hpFlat', 10)], 'upgrade'],
      [175, 'prelude-to-a-hero', 1, S('atkFlat', 14), [S('atkPct', 1), S('critDmg', 3.8), S('hpFlat', 10), S('defPct', 1.1)], 'upgrade'],
      [176, 'prelude-to-a-hero', 2, S('atkFlat', 16), [S('atkPct', 1), S('critDmg', 3.8), S('hpFlat', 10), S('defPct', 1.9)], 'upgrade'],
      [177, 'prelude-to-a-hero', 3, S('atkFlat', 18), [S('atkPct', 2), S('critDmg', 3.8), S('hpFlat', 10), S('defPct', 1.9)], 'upgrade'],
      [178, 'prelude-to-a-hero', 4, S('atkFlat', 20), [S('atkPct', 2), S('critDmg', 3.8), S('hpFlat', 21), S('defPct', 1.9)], 'upgrade'],
      [179, 'prelude-to-a-hero', 4, S('atkFlat', 20), [S('atkPct', 2), S('critDmg', 3.8), S('hpFlat', 21), S('defPct', 1.9)], 'upgrade'],
      [180, 'prelude-to-a-hero', 5, S('atkFlat', 22), [S('atkPct', 2), S('critDmg', 3.8), S('hpFlat', 21), S('defPct', 3)], 'max'],
      // The longest label, "Damage over time +1" (the owner, 2026-10-26); the "+4" badge reads as "+", the roll marks decide.
      [185, 'battlefield-evolution', 4, S('hpFlat', 33), [S('extraDmg', 3.4), S('egoRecovery', 11), S('dotDmg', 6.1), S('critRate', 1.8)], 'upgrade'],
    ];
    const r = readAll(upgradeReadRequest(), expected.map(([n]) => shot(n)), resizeWidth);
    for (const [n, setId, level, main, subs, screen] of expected) {
      const reply = r[shot(n)];
      const parsed = parseFragmentScreen(gd, fragmentReadFromReply(UPGRADE_LAYOUT, reply));
      expect({ n, screen: upgradeScreen(reply), problems: parsed.problems }).toEqual({ n, screen, problems: [] });
      expect({ n, ...parsed.draft }).toMatchObject({ n, setId, level, rarity: 'legendary', mainStat: main, substats: subs.map((x) => expect.objectContaining(x)) });
    }
    // the owner's stress test at 1280x720 (2026-10-25): the "+1" badge reads as "0"; the roll marks decide.
    // 184 is the same Upgrade screen opened from a character's Memory Fragments list.
    if (!resizeWidth) {
      const small: [number, string, string, ReturnType<typeof S>, ReturnType<typeof S>[]][] = [
        [181, 'black-wing', 'suppression', S('defFlat', 14), [S('hpFlat', 12), S('critDmg', 3.1), S('extraDmg', 2.7), S('atkPct', 0.9)]],
        [184, 'executioners-tool', 'denial', S('hpFlat', 23), [S('dotDmg', 2.7), S('defFlat', 5), S('atkFlat', 8), S('atkPct', 1.3)]],
      ];
      const r2 = readAll(upgradeReadRequest(), small.map(([n]) => shot(n)));
      for (const [n, setId, slot, main, subs] of small) {
        const reply = r2[shot(n)];
        const parsed = parseFragmentScreen(gd, fragmentReadFromReply(UPGRADE_LAYOUT, reply));
        expect({ n, screen: upgradeScreen(reply), ok: parsed.ok, problems: parsed.problems }).toEqual({ n, screen: 'upgrade', ok: true, problems: [] });
        expect({ n, ...parsed.draft }).toMatchObject({ n, setId, slot, level: 1, mainStat: main, substats: subs.map((x) => expect.objectContaining(x)) });
      }
    }
    // The fragment list's side panel, read without the slot circle (the overlay on a character's Memory Fragments).
    if (!resizeWidth) {
      const pr = readAll(slotPanelRequest(), [shot(183), shot(63)]);
      expect(readListPanelAnySlot(gd, pr[shot(183)]).draft).toMatchObject({ setId: 'executioners-tool', slot: 'denial', level: 1, mainStat: { stat: 'hpFlat', value: 23 } });
      expect(readListPanelAnySlot(gd, pr[shot(63)]).draft).toMatchObject({ setId: 'tetras-authority', slot: 'shock', level: 5 });
    }
    // The storage pop-up is not mistaken for the Upgrade screen.
    const pop = readAll(upgradeReadRequest(), [shot(170)], resizeWidth)[shot(170)];
    expect(upgradeScreen(pop)).toBeNull();
  }, 300000);

  it.each([
    ['1600x900 (as captured)', undefined],
    ['2560x1440', 2560],
  ])('reads the storage pop-up and its trash button, off and on (2026-10-25) at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const r = readAll(storageMarkRequest(), [shot(168), shot(169)], resizeWidth);
    for (const f of [shot(168), shot(169)]) {
      expect(looksLikePopup(STORAGE_LAYOUT, r[f])).toBe(true);
      const parsed = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, r[f]));
      expect(parsed.draft).toMatchObject({ slot: 'ideal', setId: 'tetras-authority', level: 5, mainStat: { stat: 'critRate', value: 27 } });
    }
    expect(trashUnmarked(r[shot(168)])).toBe(true);
    expect(trashMarked(r[shot(168)])).toBe(false);
    expect(trashMarked(r[shot(169)])).toBe(true);
    expect(trashUnmarked(r[shot(169)])).toBe(false);
  }, 300000);

  it.each([
    ['1600x900 (as captured)', undefined],
    ['2560x1440', 2560],
  ])("reads the game's set filter: panel, Select set dialog, picked cards, scrolled (2026-10-25) at %s", (_l, resizeWidth) => {
    const gd = bundledGameData();
    const panels = readAll(setFilterPanelRequest(), [shot(160), shot(161), shot(166)], resizeWidth);
    expect(filterPanelOpen(panels[shot(160)])).toBe(false);
    expect(filterPanelOpen(panels[shot(161)])).toBe(true);
    expect(readFilterSets(gd, panels[shot(161)])).toEqual([]);
    expect(readFilterSets(gd, panels[shot(166)])).toEqual(['executioners-tool', 'prelude-to-a-hero']);
    const files = [162, 163, 164, 165].map(shot);
    const dialogs = readAll(setDialogRequest(), [...files, shot(161)], resizeWidth);
    expect(setDialogOpen(dialogs[shot(161)])).toBe(false);
    const seen = files.map((f) => {
      const d = dialogs[f];
      expect(setDialogOpen(d)).toBe(true);
      const cards = readSetCards(d);
      const names = readAll(setNamesRequest(cards), [f], resizeWidth)[f];
      return { desc: matchSetName(gd, d.texts.setDesc ?? ''), cards: cards.map((c, i) => `${matchSetName(gd, names.texts[`setname${i}`] ?? '')}${c.picked ? '*' : ''}`) };
    });
    console.log(seen);
    const rows = (s: string[]) => [...s].sort();
    expect(rows(seen[0].cards)).toEqual(rows(['prelude-to-a-hero', 'executioners-tool', 'snowflake-of-our-first-meeting', 'veiled-radiance', 'sanguine-thorn', 'battlefield-evolution', 'starlight-and-dreams', 'glorys-reign']));
    expect(seen[0].desc).toBeNull();
    expect(seen[1].cards).toContain('prelude-to-a-hero*');
    expect(seen[1].cards.filter((c) => c.endsWith('*'))).toHaveLength(1);
    expect(seen[1].desc).toBe('prelude-to-a-hero');
    expect(rows(seen[2].cards.filter((c) => c.endsWith('*')))).toEqual(['executioners-tool*', 'prelude-to-a-hero*']);
    expect(seen[2].desc).toBe('executioners-tool');
    expect(rows(seen[3].cards)).toEqual(rows(['starlight-and-dreams', 'glorys-reign', 'beasts-yearning', 'judgments-flames', 'orb-of-inhibition', 'spark-of-passion', 'seths-scarab', 'instinctual-growth']));
  }, 300000);

  it.each([
    ['1600x900 (as captured)', undefined],
    ['2560x1440', 2560],
  ])("reads the game's swap confirmation (equipped by Haru) at %s", (_l, resizeWidth) => {
    const gd = bundledGameData();
    const r = readAll(fragmentListOrSwapRequest(), [shot(147), shot(63)], resizeWidth);
    console.log({ swap: r[shot(147)].texts.swapMessage, color: r[shot(147)].colors.swapConfirm });
    expect(readSwapConfirm(gd, r[shot(147)])).toMatchObject({ owner: 'haru' });
    // A normal fragment list is not mistaken for it.
    expect(readSwapConfirm(gd, r[shot(63)])).toBeNull();
  }, 240000);

  it.each([
    ['2560x1440', undefined],
    ['1920x1080', 1920],
  ])('reads the Details tabs at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const r = readAll(detailsRequest(), [shot(44), shot(45), shot(47), shot(50), shot(51), shot(48)], resizeWidth);
    console.log(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { title: v.texts.title, name: v.texts.name, level: v.texts.level, sel: selectedPortraitY(v), filled: filledSlots(v) }])));

    const rin = readStatsTab(gd, r[shot(44)]);
    expect(detailsView(r[shot(44)])).toBe('stats-tab');
    for (const f of [shot(45), shot(47), shot(50), shot(51)]) expect(detailsView(r[f]), `${f} ${r[f].texts.shockLabel} / ${r[f].texts.imaginationLabel}`).toBe('fragments-tab');
    expect(rin).toMatchObject({ characterId: 'rin', level: 60, problems: [] });

    expect(filledSlots(r[shot(45)])).toEqual([]);
    expect(filledSlots(r[shot(50)])).toEqual([]);
    expect(filledSlots(r[shot(47)]).sort()).toEqual(['denial', 'desire', 'ideal', 'imagination', 'shock', 'suppression']);
    expect(filledSlots(r[shot(51)])).toHaveLength(6);

    expect(selectedPortraitY(r[shot(45)])).toBeCloseTo(215, -1);
    expect(selectedPortraitY(r[shot(47)])).toBeCloseTo(383, -1);
    expect(selectedPortraitY(r[shot(51)])).toBeCloseTo(1118, -1);
    expect(nextPortraitClick(selectedPortraitY(r[shot(51)])!)).toEqual({ x: 107, y: 1250 });
    expect(detailsView(r[shot(48)])).toBe('slot-panel');
  }, 240000);

  it.each([
    ['2560x1440', undefined],
    ['1920x1080', 1920],
  ])('reads a worn piece from the slot panel, and refuses a suggested one, at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const r = readAll({ ...slotPanelRequest(), regions: [...slotPanelRequest().regions, ...detailsRequest().regions.filter((x) => x.key !== 'title')] }, [shot(48), shot(49), shot(59)], resizeWidth);
    console.log(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.texts])));
    const olga = readSlotPanel(gd, r[shot(48)], 'shock');
    expect(olga.problems).toEqual([]);
    expect(olga.draft).toEqual({
      slot: 'shock',
      setId: 'sanguine-thorn',
      rarity: 'legendary',
      level: 5,
      mainStat: { stat: 'atkFlat', value: 22 },
      substats: [
        { stat: 'critDmg', value: 9.9, rolls: 3 },
        { stat: 'egoRecovery', value: 6, rolls: 2 },
        { stat: 'dotDmg', value: 3.1, rolls: 1 },
        { stat: 'critRate', value: 3.7, rolls: 2 },
      ],
    });
    // Cassius (dark and gold art behind the panel): Glory's Reign Imagination.
    if (r[shot(59)]) {
      const cassius = readSlotPanel(gd, r[shot(59)], 'imagination');
      expect(cassius.problems, JSON.stringify(r[shot(59)].texts)).toEqual([]);
      expect(cassius.draft).toEqual({
        slot: 'imagination',
        setId: 'glorys-reign',
        rarity: 'legendary',
        level: 5,
        mainStat: { stat: 'egoRecovery', value: 40 },
        substats: [
          { stat: 'atkFlat', value: 7, rolls: 1 },
          { stat: 'defFlat', value: 9, rolls: 3 },
          { stat: 'extraDmg', value: 9.7, rolls: 3 },
          { stat: 'atkPct', value: 1.2, rolls: 1 },
        ],
      });
      expect(detailsView(r[shot(59)])).toBe('slot-panel');
    }
    // Owen's empty Shock slot: the panel suggests a piece with an "Equip" button.
    const owen = readSlotPanel(gd, r[shot(49)], 'shock');
    expect(owen.draft).toBeNull();
    expect(owen.problems.join(' ')).toMatch(/not "Remove"/);
  }, 240000);

  it.each([
    ['2560x1440', undefined],
    ['1920x1080', 1920],
  ])("sees a Rare piece's blue slot ring and reads it as Rare (Khalipe, screenshots 143-144) at %s", (_l, resizeWidth) => {
    const gd = bundledGameData();
    const tab = readAll(detailsRequest(), [shot(143)], resizeWidth)[shot(143)];
    expect(detailsView(tab)).toBe('fragments-tab');
    expect(filledSlots(tab)).toEqual(['ideal']);
    // Rei: six pieces, the Desire one Rare (blue ring).
    const rei = readAll(detailsRequest(), [shot(145)], resizeWidth)[shot(145)];
    const cassius = readAll(detailsRequest(), [shot(146)], resizeWidth)[shot(146)];
    expect(filledSlots(cassius)).toHaveLength(6); // dark and gold art behind the circles
    expect(filledSlots(rei).sort()).toEqual(['denial', 'desire', 'ideal', 'imagination', 'shock', 'suppression']);
    const r = readAll({ ...slotPanelRequest(), regions: [...slotPanelRequest().regions, ...detailsRequest().regions.filter((x) => x.key !== 'title')] }, [shot(144)], resizeWidth);
    const khalipe = readSlotPanel(gd, r[shot(144)], 'ideal');
    expect(khalipe.draft, JSON.stringify([khalipe.problems, r[shot(144)].texts])).toMatchObject({ slot: 'ideal', setId: 'bullet-of-order', rarity: 'rare', level: 3, mainStat: { stat: 'atkPct', value: 14 } });
  }, 240000);

  it.each([
    ['2560x1440', undefined],
    ['1920x1080', 1920],
  ])('reads the fragment list for "Equip for me" at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const files = [shot(63), shot(64), shot(71), shot(76), shot(81), shot(82), shot(86)];
    const r = readAll(fragmentListRequest(), files, resizeWidth);
    expect(Object.keys(r).sort()).toEqual([...files].sort());
    console.log(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { title: v.texts.title, ptitle: v.texts.ptitle, button: v.texts.pbutton, filter: v.texts.filterHeader, cells: filledListCells(v), fb: v.colors.filterButton }])));
    // Empty Shock slot, no filter: 15 pieces showing, the first one suggested with "Equip".
    expect(detailsView(r[shot(63)])).toBe('slot-panel');
    expect(filterPanelOpen(r[shot(63)])).toBe(false);
    expect(filterActive(r[shot(63)])).toBe(false);
    expect(filledListCells(r[shot(63)])).toBe(15);
    expect(panelButton(r[shot(63)])).toBe('equip');
    expect(readListPanel(gd, r[shot(63)], 'shock').draft).toMatchObject({ setId: 'tetras-authority', rarity: 'legendary', level: 5, mainStat: { stat: 'atkFlat', value: 22 } });
    // The filter panel open over the right side.
    expect(filterPanelOpen(r[shot(64)])).toBe(true);
    // Filtered lists: Ideal (13 pieces), Desire (6), Imagination (8).
    expect(filterActive(r[shot(71)])).toBe(true);
    expect(filledListCells(r[shot(71)])).toBe(13);
    expect(readListPanel(gd, r[shot(71)], 'ideal').draft).toMatchObject({ setId: 'tetras-authority', mainStat: { stat: 'hpPct', value: 25 } });
    expect(filledListCells(r[shot(76)])).toBe(6);
    expect(readListPanel(gd, r[shot(76)], 'desire').draft).toMatchObject({ setId: 'healers-journey', mainStat: { stat: 'hpPct', value: 25 } });
    expect(filledListCells(r[shot(81)])).toBe(8);
    expect(readListPanel(gd, r[shot(81)], 'imagination').draft).toMatchObject({ setId: 'tetras-authority', mainStat: { stat: 'defPct', value: 25 } });
    // A worn piece shows "Remove" (never clicked); a lock icon on the first card does not hide it.
    expect(panelButton(r[shot(82)])).toBe('remove');
    expect(filledListCells(r[shot(82)])).toBe(15);
    // Diana's Ideal list filtered to her build's sets (2026-10-25): a Rare (blue) card in 8th place, 12 pieces.
    const rare = readAll(fragmentListRequest(), [shot(167)], resizeWidth)[shot(167)];
    expect(filledListCells(rare)).toBe(12);
    expect(filterActive(rare)).toBe(true);
    expect(filterActive(r[shot(82)])).toBe(false);
    expect(filterActive(r[shot(86)])).toBe(true);
  }, 240000);

  it.each([
    ['2560x1440', undefined],
    ['1920x1080', 1920],
  ])('reads an unlevelled (+0) piece in the list: no "+N" badge, a locked "Unlock upon upgrading 1" line, at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const r = readAll(fragmentListRequest(), [shot(10)], resizeWidth);
    const res = readListPanel(gd, r[shot(10)], 'shock');
    expect(res.problems).toEqual([]);
    expect(res.draft).toEqual({
      slot: 'shock',
      setId: 'prelude-to-a-hero',
      rarity: 'legendary',
      level: 0,
      mainStat: { stat: 'atkFlat', value: 12 },
      substats: [
        { stat: 'defPct', value: 1.2, rolls: 1 },
        { stat: 'extraDmg', value: 2.7, rolls: 1 },
        { stat: 'atkPct', value: 1, rolls: 1 },
      ],
    });
  }, 240000);

  it.each([
    ['2560x1440', undefined],
    ['1920x1080', 1920],
  ])('reads a Crit Chance Ideal piece over bright art at %s', (_l, resizeWidth) => {
    const gd = bundledGameData();
    const r = readAll(fragmentListRequest(), [shot(87)], resizeWidth);
    const v = r[shot(87)];
    const res = readListPanel(gd, v, 'ideal');
    console.log(JSON.stringify({ texts: v.texts, problems: res.problems, corrections: res.corrections }, null, 1));
    expect(res.problems).toEqual([]);
    expect(res.draft).toMatchObject({ setId: 'battlefield-evolution', level: 5, mainStat: { stat: 'critRate', value: 27 } });
  }, 240000);
});
