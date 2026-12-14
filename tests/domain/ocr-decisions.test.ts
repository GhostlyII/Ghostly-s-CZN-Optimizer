import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import {
  detailsRequest,
  detailsView,
  filledListCells,
  filledSlots,
  fragmentListRequest,
  panelButton,
  readAffinityLevel,
  readClassIcon,
  readListPanel,
  readSlotPanel,
  readStatsTab,
  slotPanelRequest,
} from '@/domain/ocr/characterScreens';
import {
  fragmentReadFromReply,
  parseFragmentScreen,
  storageMarkRequest,
  trashMarked,
  trashUnmarked,
  UPGRADE_LAYOUT,
  STORAGE_LAYOUT,
  upgradeReadRequest,
  type ScreenReadReply,
  type ScreenReadRequest,
} from '@/domain/ocr/fragmentScreen';
import type { SlotId } from '@/domain/types';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

/**
 * OCR Stage 1a (2026-11-21): decision-level accuracy at smaller window sizes. Each decision the helpers act on (which tab,
 * which character, level, Affinity, class icon, filled slots, the piece on a panel or list, the Upgrade read, storage
 * marks) must be right or unknown, never wrong. 2560 fixtures are downscaled by the harness to 1920, 1600 and 1280;
 * 1600 captures (150-185) are read as captured and at 1280. Opt-in: CZNO_SCREENSHOTS_DIR (and CZNO_OCR_RUNNER=webview to
 * read in Edge without the app). CZNO_BENCH_OUT, when set, gets the tally as ocr-decisions.json.
 * Expected values come from the existing 2560/1600 screen tests and the file names; the levels of 89, 186 and 187 are
 * the 2560 read (marked "ref").
 */
const dir = screenshotsDir;
const BIG = [1920, 1600, 1280];
const CAPTURED_1600 = [undefined, 1280] as const;

type Tally = { decisions: number; unknown: number; wrong: string[]; unknowns: string[] };
const tally: Record<string, Tally> = {};
function rec(width: number | string, what: string, expected: unknown, got: unknown, unknown: boolean) {
  const t = (tally[String(width)] ??= { decisions: 0, unknown: 0, wrong: [], unknowns: [] });
  t.decisions++;
  if (unknown) {
    t.unknown++;
    t.unknowns.push(what);
  } else if (JSON.stringify(got) !== JSON.stringify(expected)) t.wrong.push(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
}

function readAll(request: ScreenReadRequest, nums: number[], width?: number): Record<number, ScreenReadReply> {
  const files = nums.map((n) => [n, shot(n)] as const).filter(([, f]) => existsSync(join(dir!, f)));
  const r = runReader(request, files.map(([, f]) => join(dir!, f)), width);
  return Object.fromEntries(files.map(([n, f]) => [n, r[f]]));
}

const pick = <T extends object>(o: T | null | undefined, keys: (keyof T)[]) => (o ? Object.fromEntries(keys.map((k) => [k, o[k]])) : null);

describe.skipIf(!dir)('OCR decisions at smaller sizes (right or unknown, never wrong)', () => {
  const gd = bundledGameData();

  // Stats tabs: who, level, Affinity, and Fei/Rei's class icon.
  const STATS: [number, string, number, number, ('big' | '1600')][] = [
    [8, 'magna', 40, 15, 'big'],
    [44, 'rin', 60, 25, 'big'],
    [89, 'nia', 0, 15, 'big'],
    [186, 'fei', 0, 22, 'big'],
    [187, 'rei', 0, 19, 'big'],
    [150, 'rin', 0, 25, '1600'],
    [152, 'beryl', 50, 16, '1600'],
  ];
  const TABS: [number, string][] = [
    [44, 'stats-tab'], [45, 'fragments-tab'], [47, 'fragments-tab'], [50, 'fragments-tab'], [51, 'fragments-tab'], [48, 'slot-panel'],
    [8, 'stats-tab'], [89, 'stats-tab'], [186, 'stats-tab'], [187, 'stats-tab'],
    [150, 'stats-tab'], [151, 'partners-tab'], [152, 'stats-tab'], [153, 'partners-tab'],
  ];
  const ALL6 = ['denial', 'desire', 'ideal', 'imagination', 'shock', 'suppression'];
  const FILLED: [number, string[]][] = [[45, []], [47, ALL6], [50, []], [51, ALL6]];

  it('Details tabs and the Stats tab', () => {
    const ref = readAll(detailsRequest(), [89, 186, 187, 150]);
    const refLevel = (n: number) => readStatsTab(gd, ref[n]).level;
    const groups: [number | undefined, number[]][] = [
      ...BIG.map((w) => [w, [8, 44, 45, 47, 48, 50, 51, 89, 186, 187]] as [number, number[]]),
      ...CAPTURED_1600.map((w) => [w, [150, 151, 152, 153]] as [number | undefined, number[]]),
    ];
    for (const [w, nums] of groups) {
      const r = readAll(detailsRequest(), nums, w);
      const label = w ?? 1600;
      for (const [n, view] of TABS.filter(([n]) => nums.includes(n))) {
        const v = detailsView(r[n]);
        rec(label, `${n} view`, view, v, v === 'other');
      }
      for (const [n, slots] of FILLED.filter(([n]) => nums.includes(n))) rec(label, `${n} filled`, slots, [...filledSlots(r[n])].sort(), false);
      for (const [n, id, level, aff] of STATS.filter(([n]) => nums.includes(n))) {
        const st = readStatsTab(gd, r[n]);
        rec(label, `${n} name`, id, st.characterId, st.characterId === null);
        const want = level || refLevel(n) || null;
        rec(label, `${n} level${level ? '' : ' (ref)'}`, want, st.level, st.level === null);
        const a = readAffinityLevel(r[n]);
        rec(label, `${n} affinity`, aff, a, a === null);
        if (id === 'fei' || id === 'rei') {
          const cls = readClassIcon(r[n]);
          rec(label, `${n} class icon`, gd.characterById[id].class, cls, cls === null);
        }
      }
    }
  }, 900000);

  it('slot panel: the worn piece, or no piece for a suggestion', () => {
    const req = { ...slotPanelRequest(), regions: [...slotPanelRequest().regions, ...detailsRequest().regions.filter((x) => x.key !== 'title')] };
    const keys = ['slot', 'setId', 'rarity', 'level', 'mainStat'] as const;
    const expected: [number, SlotId, object | null][] = [
      [48, 'shock', { slot: 'shock', setId: 'sanguine-thorn', rarity: 'legendary', level: 5, mainStat: { stat: 'atkFlat', value: 22 } }],
      [59, 'imagination', { slot: 'imagination', setId: 'glorys-reign', rarity: 'legendary', level: 5, mainStat: { stat: 'egoRecovery', value: 40 } }],
      [49, 'shock', null],
    ];
    for (const w of BIG) {
      const r = readAll(req, expected.map(([n]) => n), w);
      for (const [n, slot, want] of expected) {
        if (!r[n]) continue;
        const res = readSlotPanel(gd, r[n], slot);
        // For the suggestion (49) a piece read is wrong; "no piece" is the right answer, not an unknown.
        rec(w, `${n} panel piece`, want, pick(res.draft, [...keys]), want !== null && res.draft === null);
      }
    }
  }, 900000);

  it('fragment list: piece on the side panel, filled cells and the panel button', () => {
    const expected: [number, SlotId, object | null, number, string][] = [
      [63, 'shock', { setId: 'tetras-authority', level: 5, mainStat: { stat: 'atkFlat', value: 22 } }, 15, 'equip'],
      [71, 'ideal', { setId: 'tetras-authority', mainStat: { stat: 'hpPct', value: 25 } }, 13, ''],
      [76, 'desire', { setId: 'healers-journey', mainStat: { stat: 'hpPct', value: 25 } }, 6, ''],
      [81, 'imagination', { setId: 'tetras-authority', mainStat: { stat: 'defPct', value: 25 } }, 8, ''],
      [82, 'shock', null, 15, 'remove'],
    ];
    for (const w of BIG) {
      const r = readAll(fragmentListRequest(), expected.map(([n]) => n), w);
      for (const [n, slot, want, cells, button] of expected) {
        if (want) {
          const d = readListPanel(gd, r[n], slot).draft;
          rec(w, `${n} list piece`, want, pick(d, Object.keys(want) as never[]), d === null);
        }
        rec(w, `${n} cells`, cells, filledListCells(r[n]), false);
        if (button) {
          const b = panelButton(r[n]);
          rec(w, `${n} button`, button, b, b === 'other');
        }
      }
    }
  }, 900000);

  it('Upgrade screen and storage marks (1600 captures, as captured and at 1280)', () => {
    const UP: [number, string, number, string, number][] = [
      [171, 'starlight-and-dreams', 1, 'defFlat', 14], [172, 'starlight-and-dreams', 2, 'defFlat', 16],
      [174, 'prelude-to-a-hero', 0, 'atkFlat', 12], [175, 'prelude-to-a-hero', 1, 'atkFlat', 14], [176, 'prelude-to-a-hero', 2, 'atkFlat', 16],
      [177, 'prelude-to-a-hero', 3, 'atkFlat', 18], [178, 'prelude-to-a-hero', 4, 'atkFlat', 20], [179, 'prelude-to-a-hero', 4, 'atkFlat', 20],
      [180, 'prelude-to-a-hero', 5, 'atkFlat', 22], [185, 'battlefield-evolution', 4, 'hpFlat', 33],
    ];
    for (const w of CAPTURED_1600) {
      const label = w ?? 1600;
      const r = readAll(upgradeReadRequest(), UP.map(([n]) => n), w);
      for (const [n, setId, level, stat, value] of UP) {
        const p = parseFragmentScreen(gd, fragmentReadFromReply(UPGRADE_LAYOUT, r[n]));
        const ok = p.draft && p.problems.length === 0 ? p.draft : null;
        rec(label, `${n} upgrade`, { setId, level, mainStat: { stat, value } }, ok && { setId: ok.setId, level: ok.level, mainStat: ok.mainStat }, ok === null);
      }
      const s = readAll(storageMarkRequest(), [168, 169], w);
      for (const [n, marked] of [[168, false], [169, true]] as const) {
        const m = trashMarked(s[n]);
        const u = trashUnmarked(s[n]);
        rec(label, `${n} trash mark`, marked, m, m === u);
        const d = parseFragmentScreen(gd, fragmentReadFromReply(STORAGE_LAYOUT, s[n])).draft;
        rec(label, `${n} storage piece`, { slot: 'ideal', setId: 'tetras-authority', level: 5 }, d && { slot: d.slot, setId: d.setId, level: d.level }, d === null);
      }
    }
  }, 900000);

  it('reports the tally: 0 wrong at every size', () => {
    const summary = Object.fromEntries(Object.entries(tally).map(([w, t]) => [w, { decisions: t.decisions, unknown: t.unknown, unknownPct: Math.round((1000 * t.unknown) / t.decisions) / 10, wrong: t.wrong.length, unknowns: t.unknowns, wrongs: t.wrong }]));
    console.log(JSON.stringify(summary, null, 1));
    if (process.env.CZNO_BENCH_OUT) {
      mkdirSync(process.env.CZNO_BENCH_OUT, { recursive: true });
      writeFileSync(join(process.env.CZNO_BENCH_OUT, 'ocr-decisions.json'), JSON.stringify(summary, null, 1), 'utf8');
    }
    for (const t of Object.values(tally)) expect(t.wrong).toEqual([]);
  });
});
