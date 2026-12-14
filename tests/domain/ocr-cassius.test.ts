import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import {
  detailsRequest,
  detailsView,
  readAffinityLevel,
  readPartnersTab,
  partnersRequest,
  readSwapConfirm,
  fragmentListOrSwapRequest,
  readStatsTab,
  filledSlots,
  fragmentListRequest,
  matchSetName,
  readListPanel,
  readSetCards,
  readSlotPanel,
  setDialogOpen,
  setDialogRequest,
  setNamesRequest,
  slotPanelRequest,
} from '@/domain/ocr/characterScreens';
import {
  fragmentReadFromReply,
  parseFragmentScreen,
  storageMarkRequest,
  STORAGE_LAYOUT,
  trashMarked,
  trashUnmarked,
  UPGRADE_LAYOUT,
  upgradeReadRequest,
  upgradeScreen,
  type ScreenReadReply,
} from '@/domain/ocr/fragmentScreen';
import type { SlotId } from '@/domain/types';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * Real window captures at 1280x720, 1600x900 and 1920x1080 (the owner, 2026-11-21, fixtures 188-234, Cassius' worn pieces and
 * the set dialog; the window frame was cropped off, as the app captures only the client area). Every decision must be
 * right or unknown, never wrong. Opt-in: CZNO_SCREENSHOTS_DIR (CZNO_OCR_RUNNER=webview reads in Edge, no app started).
 * Expected pieces are transcribed from the screenshots; all are Legendary and +5 unless "level" says otherwise.
 */
const dir = screenshotsDir;
type Sub = [string, number, number]; // stat, value, rolls
type Piece = { setId: string; slot: SlotId; level: number; main: [string, number]; subs: Sub[] };

const P: Record<string, Piece> = {
  'blackwing-shock': { setId: 'black-wing', slot: 'shock', level: 5, main: ['atkFlat', 22], subs: [['defPct', 2.1, 2], ['defFlat', 9, 2], ['critRate', 3, 2], ['atkPct', 2.5, 2]] },
  'blackwing-suppression': { setId: 'black-wing', slot: 'suppression', level: 5, main: ['defFlat', 22], subs: [['critDmg', 5.2, 2], ['critRate', 2, 1], ['egoRecovery', 7, 2], ['hpFlat', 33, 3]] },
  'tetras-denial': { setId: 'tetras-authority', slot: 'denial', level: 5, main: ['hpFlat', 37], subs: [['hpPct', 3.1, 3], ['atkFlat', 7, 1], ['defPct', 2.9, 3], ['defFlat', 5, 1]] },
  'healers-ideal': { setId: 'healers-journey', slot: 'ideal', level: 5, main: ['hpPct', 25], subs: [['egoRecovery', 10, 2], ['hpFlat', 10, 1], ['atkFlat', 13, 2], ['defFlat', 12, 3]] },
  'healers-desire': { setId: 'healers-journey', slot: 'desire', level: 5, main: ['hpPct', 25], subs: [['defFlat', 9, 2], ['defPct', 2.7, 3], ['hpFlat', 22, 2], ['egoRecovery', 2, 1]] },
  'tetras-imagination': { setId: 'tetras-authority', slot: 'imagination', level: 5, main: ['defPct', 25], subs: [['hpFlat', 34, 3], ['atkFlat', 20, 3], ['hpPct', 1.2, 1], ['atkPct', 1.2, 1]] },
  'snowflake-suppression': { setId: 'snowflake-of-our-first-meeting', slot: 'suppression', level: 5, main: ['defFlat', 22], subs: [['dotDmg', 6.6, 2], ['hpPct', 1.1, 1], ['defPct', 2.9, 3], ['hpFlat', 21, 2]] },
  'snowflake-denial': { setId: 'snowflake-of-our-first-meeting', slot: 'denial', level: 5, main: ['hpFlat', 37], subs: [['atkPct', 0.8, 1], ['critRate', 4.9, 3], ['defPct', 3.5, 3], ['defFlat', 4, 1]] },
  'snowflake-desire': { setId: 'snowflake-of-our-first-meeting', slot: 'desire', level: 5, main: ['hpPct', 25], subs: [['atkFlat', 7, 1], ['hpFlat', 32, 3], ['defFlat', 6, 2], ['extraDmg', 5.9, 2]] },
  'snowflake-imagination': { setId: 'snowflake-of-our-first-meeting', slot: 'imagination', level: 5, main: ['defPct', 25], subs: [['hpPct', 1.2, 1], ['atkFlat', 13, 2], ['defFlat', 11, 3], ['hpFlat', 21, 2]] },
  'cursedcorpse-imagination': { setId: 'cursed-corpse', slot: 'imagination', level: 5, main: ['atkPct', 25], subs: [['dotDmg', 3.3, 1], ['extraDmg', 12.9, 4], ['defPct', 2, 2], ['hpPct', 1, 1]] },
  'lineofjustice-denial': { setId: 'line-of-justice', slot: 'denial', level: 5, main: ['hpFlat', 37], subs: [['critDmg', 8.3, 3], ['hpPct', 2.3, 2], ['critRate', 2.8, 2], ['egoRecovery', 3, 1]] },
  'lineofjustice-anomaly-ideal': { setId: 'line-of-justice', slot: 'ideal', level: 5, main: ['critRate', 27], subs: [['atkPct', 3.5, 3], ['dotDmg', 8.4, 3], ['hpPct', 1.3, 1], ['defFlat', 5, 1]] },
  'lineofjustice-longing-desire': { setId: 'line-of-justice', slot: 'desire', level: 5, main: ['orderDmg', 16], subs: [['egoRecovery', 4, 1], ['atkFlat', 8, 1], ['defPct', 3.3, 3], ['critRate', 5.2, 3]] },
  'lineofjustice-vision-imagination': { setId: 'line-of-justice', slot: 'imagination', level: 5, main: ['defPct', 25], subs: [['extraDmg', 5.5, 2], ['atkPct', 1.8, 2], ['egoRecovery', 6, 2], ['critRate', 3.2, 2]] },
  'conquerors-imagination-unlevelled': { setId: 'conquerors-aspect', slot: 'imagination', level: 0, main: ['atkPct', 7.5], subs: [['atkFlat', 5, 1], ['critDmg', 3.4, 1], ['critRate', 1.9, 1]] },
  'offering-vision-unlevelled': { setId: 'offering-of-the-void', slot: 'imagination', level: 0, main: ['egoRecovery', 10], subs: [['hpFlat', 10, 1], ['atkFlat', 7, 1], ['defFlat', 4, 1]] },
};

const files = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// Fixture numbers by kind; the name after "cassius_" picks the piece.
const NAMES = (n: number): string => {
  const f = shot(n);
  return f.replace(/^\d+_game_\d+_cassius_/, '').replace(/\.png$/, '');
};
const SIZE = (n: number): number => Number(/^\d+_game_(\d+)_/.exec(shot(n))![1]);

type Tally = { decisions: number; unknown: string[]; wrong: string[] };
const tally: Record<number, Tally> = {};
function rec(size: number, what: string, expected: unknown, got: unknown, unknown: boolean) {
  const t = (tally[size] ??= { decisions: 0, unknown: [], wrong: [] });
  t.decisions++;
  if (unknown) t.unknown.push(what);
  else if (JSON.stringify(got) !== JSON.stringify(expected)) t.wrong.push(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
}

describe.skipIf(!dir)('real captures of Cassius at 1280, 1600 and 1920 (fixtures 188-234)', () => {
  const gd = bundledGameData();
  const have = (n: number) => !!dir && existsSync(join(dir, shot(n)));

  it('worn pieces: tab, filled slots and the piece on the panel', () => {
    const nums = files(188, 225).filter(have);
    const req = { ...slotPanelRequest(), regions: [...slotPanelRequest().regions, ...detailsRequest().regions.filter((x) => x.key !== 'title')] };
    const r = runReader(req, nums.map((n) => join(dir!, shot(n))));
    for (const n of nums) {
      const reply = r[shot(n)] as ScreenReadReply;
      const key = NAMES(n);
      const p = P[key];
      const size = SIZE(n);
      const view = detailsView(reply);
      rec(size, `${n} ${key} view`, 'slot-panel', view, view === 'other');
      // The "+N" badge itself must read (2026-11-21: it read on 1 of 144 live pieces at 1280 before the crop was re-measured).
      const badge = (reply.texts.plevel ?? '').replace(/\s/g, '');
      rec(size, `${n} ${key} level badge`, '+5', badge, badge === '');
      const res = readSlotPanel(gd, reply, p.slot);
      const d = res.draft;
      rec(size, `${n} ${key} piece`, { setId: p.setId, slot: p.slot, rarity: 'legendary', level: p.level, main: p.main, subs: p.subs },
        d && { setId: d.setId, slot: d.slot, rarity: d.rarity, level: d.level, main: [d.mainStat.stat, d.mainStat.value], subs: d.substats.map((s) => [s.stat, s.value, s.rolls]) }, d === null);
    }
  }, 900000);

  it('unlevelled pieces in the fragment list (no +N badge, "Unlock upon upgrading")', () => {
    const nums = [226, 227, 228].filter(have);
    const r = runReader(fragmentListRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const n of nums) {
      const key = NAMES(n);
      const p = P[key];
      const d = readListPanel(gd, r[shot(n)], p.slot).draft;
      rec(SIZE(n), `${n} ${key} list piece`, { setId: p.setId, slot: p.slot, rarity: 'legendary', level: p.level, main: p.main, subs: p.subs },
        d && { setId: d.setId, slot: d.slot, rarity: d.rarity, level: d.level, main: [d.mainStat.stat, d.mainStat.value], subs: d.substats.map((s) => [s.stat, s.value, s.rolls]) }, d === null);
    }
  }, 900000);

  it('Select set dialog: open, every card name matches a real set', () => {
    const nums = files(229, 234).filter(have);
    const r = runReader(setDialogRequest(), nums.map((n) => join(dir!, shot(n))));
    const ALL = new Set(gd.sets.map((s: { id: string }) => s.id));
    for (const n of nums) {
      const reply = r[shot(n)];
      const size = SIZE(n);
      rec(size, `${n} dialog open`, true, setDialogOpen(reply), !setDialogOpen(reply));
      const cards = readSetCards(reply);
      const names = runReader(setNamesRequest(cards), [join(dir!, shot(n))])[shot(n)];
      const got = cards.map((c, i) => matchSetName(gd, names.texts[`setname${i}`] ?? ''));
      got.forEach((id, i) => rec(size, `${n} card ${i}`, true, id !== null && ALL.has(id), id === null));
      console.log(n, got.join(','));
    }
  }, 900000);

  it('Select set dialog: a card with the orange "recommended" badge on the scan strip is still found (fixture 276, 5.0.103 live finding)', () => {
    if (!have(276)) return;
    const f = join(dir!, shot(276));
    const reply = runReader(setDialogRequest(), [f])[shot(276)];
    const cards = readSetCards(reply);
    expect(cards).toHaveLength(8);
    const names = runReader(setNamesRequest(cards), [f])[shot(276)];
    const got = cards.map((_, i) => matchSetName(gd, names.texts[`setname${i}`] ?? ''));
    expect(got).toContain('veiled-radiance');
    expect(got).not.toContain(null);
  }, 900000);

  it('live 1920x1080 and 1280x720 list panels, one per set (fixtures 286-307, 321-328): set matches, no problems; empty lists give no piece', () => {
    const nums = [...files(286, 307), ...files(321, 328)].filter(have);
    if (nums.length === 0) return;
    const r = runReader(fragmentListRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const n of nums) {
      const id = /list-(.+?)-ideal-filtered/.exec(shot(n))![1];
      const empty = ['spark-of-passion', 'instinctual-growth', 'bullet-of-order'].includes(id);
      const res = readListPanel(gd, r[shot(n)], 'ideal');
      if (empty) {
        expect(res.draft, `${n} ${id}`).toBeNull();
        continue;
      }
      expect(res.problems, `${n} ${id}`).toEqual([]);
      expect(res.draft?.setId, `${n} ${id}`).toBe(id);
      // Offering of the Void: "Extra Damage +2 +9%" read as 3 at zoom 1 (live finding 2026-11-21).
      if (id === 'offering-of-the-void') expect(res.draft?.substats.find((s) => s.stat === 'extraDmg')).toMatchObject({ value: 9, rolls: 3 });
    }
  }, 900000);

  it('Stats tabs at 1280x720 (fixtures 235-240): tab, name, level and Affinity', () => {
    const E: [number, string, number][] = [[235, 'blazebell', 21], [236, 'rossweisse', 21], [237, 'arabella', 24], [238, 'tenebria', 12], [239, 'adelheid', 21], [240, 'heidemarie', 34], [273, 'rin', 25]];
    const nums = E.map(([n]) => n).filter(have);
    const r = runReader(detailsRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const [n, id, aff] of E.filter(([n]) => nums.includes(n))) {
      const reply = r[shot(n)];
      const v = detailsView(reply);
      rec(1280, `${n} ${id} view`, 'stats-tab', v, v === 'other');
      const st = readStatsTab(gd, reply);
      rec(1280, `${n} ${id} name`, id, st.characterId, st.characterId === null);
      rec(1280, `${n} ${id} level`, 60, st.level, st.level === null);
      const a = readAffinityLevel(reply);
      rec(1280, `${n} ${id} affinity`, aff, a, a === null);
    }
  }, 900000);

  // Fixtures 243-270 (2026-11-21): Stats tabs at 1600/1920, the Upgrade screen at every level, storage marks, Partners,
  // the Select set dialog with a selection, the swap confirmation and a Rare piece, at 1280 and 1920.
  const draftOf = (d: any) => d && { setId: d.setId, slot: d.slot, rarity: d.rarity, level: d.level, main: [d.mainStat.stat, d.mainStat.value], subs: d.substats.map((x: any) => [x.stat, x.value, x.rolls]) };
  const sameLevels = (lvl: number, n1: number, n2: number, want: object): [number, number, object][] => [[n1, lvl, want], [n2, lvl, want]];
  const UP: [number, number, object][] = [
    ...sameLevels(0, 245, 246, { main: ['atkFlat', 12], subs: [['defPct', 0.8, 1], ['critDmg', 3.7, 1], ['hpFlat', 10, 1]] }),
    ...sameLevels(1, 247, 248, { main: ['atkFlat', 14], subs: [['defPct', 0.8, 1], ['critDmg', 3.7, 1], ['hpFlat', 10, 1], ['dotDmg', 3.4, 1]] }),
    ...sameLevels(2, 249, 250, { main: ['atkFlat', 16], subs: [['defPct', 2, 2], ['critDmg', 3.7, 1], ['hpFlat', 10, 1], ['dotDmg', 3.4, 1]] }),
    ...sameLevels(3, 251, 252, { main: ['atkFlat', 18], subs: [['defPct', 2, 2], ['critDmg', 3.7, 1], ['hpFlat', 10, 1], ['dotDmg', 6.1, 2]] }),
    ...sameLevels(4, 253, 254, { main: ['atkFlat', 20], subs: [['defPct', 2, 2], ['critDmg', 6.5, 2], ['hpFlat', 10, 1], ['dotDmg', 6.1, 2]] }),
    [255, 5, { main: ['atkFlat', 22], subs: [['defPct', 2, 2], ['critDmg', 6.5, 2], ['hpFlat', 10, 1], ['dotDmg', 9.1, 3]] }],
    [256, 5, { main: ['atkFlat', 22], subs: [['defFlat', 8, 2], ['atkPct', 2, 2], ['defPct', 2.3, 2], ['hpFlat', 22, 2]] }],
  ];

  it('Stats tabs of Olga at 1600 and 1920, and the Upgrade screen at +0 to MAX (1280 and 1920)', () => {
    const sn = [243, 244].filter(have);
    const st = runReader(detailsRequest(), sn.map((n) => join(dir!, shot(n))));
    for (const n of sn) {
      const reply = st[shot(n)];
      const sz = SIZE(n);
      const v = detailsView(reply);
      rec(sz, `${n} olga view`, 'stats-tab', v, v === 'other');
      const t = readStatsTab(gd, reply);
      rec(sz, `${n} olga name`, 'olga', t.characterId, t.characterId === null);
      rec(sz, `${n} olga level`, 60, t.level, t.level === null);
      const a = readAffinityLevel(reply);
      rec(sz, `${n} olga affinity`, 23, a, a === null);
    }
    const nums = UP.map(([n]) => n).filter(have);
    const r = runReader(upgradeReadRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const [n, level, want] of UP.filter(([n]) => nums.includes(n))) {
      const reply = r[shot(n)];
      const sz = SIZE(n);
      const screen = upgradeScreen(reply);
      rec(sz, `${n} upgrade screen`, level === 5 ? 'max' : 'upgrade', screen, screen === null);
      const parsed = parseFragmentScreen(gd, fragmentReadFromReply(UPGRADE_LAYOUT, reply));
      const d = parsed.problems.length ? null : draftOf(parsed.draft);
      rec(sz, `${n} upgrade +${level}`, { setId: 'veiled-radiance', slot: 'shock', rarity: 'legendary', level, ...want }, d, d === null);
    }
  }, 900000);

  it('storage marks, Partners, the Select set dialog with a selection, the swap confirmation and a Rare piece', () => {
    const stor = [257, 258, 259, 260].filter(have);
    const r = runReader(storageMarkRequest(), stor.map((n) => join(dir!, shot(n))));
    for (const n of stor) {
      const marked = NAMES(n).endsWith('trash-on');
      const m = trashMarked(r[shot(n)]);
      const u = trashUnmarked(r[shot(n)]);
      rec(SIZE(n), `${n} trash mark`, marked, m, m === u);
      const d = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, r[shot(n)])).draft;
      rec(SIZE(n), `${n} storage piece`, { setId: 'tetras-authority', slot: 'suppression', rarity: 'legendary', level: 5, main: ['defFlat', 22], subs: [['egoRecovery', 3, 1], ['critDmg', 5.8, 2], ['atkFlat', 20, 3], ['hpFlat', 22, 2]] }, draftOf(d), d === null);
    }
    // Partners: the same Douglas at both sizes; his name and level are certain, promotion and ego must agree across sizes.
    const pn = [261, 262, 263, 264].filter(have);
    const p = runReader(partnersRequest(), pn.map((n) => join(dir!, shot(n))));
    const seen: Record<number, unknown> = {};
    for (const n of pn) {
      const t = readPartnersTab(gd, p[shot(n)]);
      const sz = SIZE(n);
      if (NAMES(n).includes('assign')) rec(sz, `${n} no partner`, null, t.partnerId, t.partnerId === undefined);
      else {
        rec(sz, `${n} partner`, 'douglas', t.partnerId, !t.partnerId);
        rec(sz, `${n} partner level`, 10, t.level, t.level === null);
        seen[sz] = { promotion: t.promotion, ego: t.ego };
      }
    }
    if (seen[1280] && seen[1920]) rec(1920, 'douglas promotion/ego agree across sizes', seen[1280], seen[1920], false);
    console.log('douglas', JSON.stringify(seen));
    // Select set dialog with one card selected and its description showing.
    for (const [n, want] of [[265, 'battlefield-evolution'], [266, 'starlight-and-dreams']] as const) {
      if (!have(n)) continue;
      const d = runReader(setDialogRequest(), [join(dir!, shot(n))])[shot(n)];
      rec(SIZE(n), `${n} dialog open`, true, setDialogOpen(d), !setDialogOpen(d));
      const desc = matchSetName(gd, d.texts.setDesc ?? '');
      rec(SIZE(n), `${n} selected set description`, want, desc, desc === null);
    }
    // The swap confirmation names who wears the piece.
    for (const n of [267, 268].filter(have)) {
      const sw = readSwapConfirm(gd, runReader(fragmentListOrSwapRequest(), [join(dir!, shot(n))])[shot(n)]);
      rec(SIZE(n), `${n} swap owner`, 'nia', sw?.owner, sw === null || sw.owner === null);
    }
    // A Rare (blue) piece worn on the Desire slot.
    const req = { ...slotPanelRequest(), regions: [...slotPanelRequest().regions, ...detailsRequest().regions.filter((x) => x.key !== 'title')] };
    for (const n of [269, 270].filter(have)) {
      const rr = runReader(req, [join(dir!, shot(n))])[shot(n)];
      const d = readSlotPanel(gd, rr, 'desire').draft;
      rec(SIZE(n), `${n} rare piece`, { setId: 'seths-scarab', slot: 'desire', rarity: 'rare', level: 4, main: ['voidDmg', 8.9], subs: [['atkPct', 1.2, 2], ['critDmg', 1.6, 1], ['defFlat', 6, 2], ['egoRecovery', 3, 1]] }, draftOf(d), d === null);
    }
  }, 900000);

  it('Memory Fragments tab with empty slots and an unlevelled worn piece (fixtures 271-272)', () => {
    const nums = [271, 272].filter(have);
    const req = { ...slotPanelRequest(), regions: [...slotPanelRequest().regions, ...detailsRequest().regions.filter((x) => x.key !== 'title')] };
    const r = runReader(req, nums.map((n) => join(dir!, shot(n))));
    const ring = runReader(detailsRequest(), nums.map((n) => join(dir!, shot(n))));
    for (const n of nums) {
      const reply = r[shot(n)];
      const sz = SIZE(n);
      const v = detailsView(reply);
      rec(sz, `${n} view`, 'slot-panel', v, v === 'other');
      rec(sz, `${n} filled slots`, ['ideal', 'shock'], [...filledSlots(ring[shot(n)])].sort(), false);
      const d = readSlotPanel(gd, reply, 'ideal').draft;
      rec(sz, `${n} unlevelled ideal`, { setId: 'beasts-yearning', slot: 'ideal', rarity: 'legendary', level: 0, main: ['hpPct', 7.5], subs: [['atkFlat', 8, 1], ['hpFlat', 10, 1], ['critRate', 1.2, 1]] }, draftOf(d), d === null);
    }
  }, 900000);

  it('reports the tally: 0 wrong and 0 unknown at every size', () => {
    const summary = Object.fromEntries(Object.entries(tally).map(([w, t]) => [w, { decisions: t.decisions, unknown: t.unknown, wrong: t.wrong }]));
    console.log(JSON.stringify(summary, null, 1));
    if (process.env.CZNO_BENCH_OUT) {
      mkdirSync(process.env.CZNO_BENCH_OUT, { recursive: true });
      writeFileSync(join(process.env.CZNO_BENCH_OUT, 'ocr-cassius.json'), JSON.stringify(summary, null, 1), 'utf8');
    }
    // These captures all read (2026-11-21, after the Set Effect second signal): any unknown or wrong decision is a regression.
    for (const t of Object.values(tally)) {
      expect(t.wrong).toEqual([]);
      expect(t.unknown).toEqual([]);
    }
    expect(Object.keys(tally).sort()).toEqual(['1280', '1600', '1920']);
  });
});
