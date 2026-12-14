import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { AFFINITY, DETAILS, EGO, FRAGMENT_LIST, neverClickAt, SET_FILTER, SWAP_CONFIRM, readListPanel } from '@/domain/ocr/characterScreens';
import { compareWithTarget, equipmentChanges, planEquipment } from '@/domain/ocr/equipPlan';
import type { ScreenReadReply, ScreenReadRequest } from '@/domain/ocr/fragmentScreen';
import type { Fragment, SlotId } from '@/domain/types';
import type { CznoApi, ScanWindow } from '@/shared/czno-api';
import { equipTargetsKey, loadEquipProgress, saveEquipProgress, setEquipScanDeps, useEquipScan } from '@/state/equipScan';

const gd = bundledGameData();
const ORANGE: [number, number, number] = [255, 150, 0];
const WARM: [number, number, number] = [255, 238, 220];
const GREY: [number, number, number] = [231, 234, 238];
const BLUE: [number, number, number] = [51, 160, 243];

interface Piece {
  title: string;
  level: string;
  rows: [string, string][];
}

const SANGUINE_SHOCK: Piece = { title: 'Sanguine Thorn Shock', level: '+5', rows: [['Attack', '+22'], ['Critical Damage +2', '+9.9%'], ['Ego Recovery +1', '+6'], ['Damage over time', '+3.1%'], ['Critical Chance +1', '+3.7%']] };
const TETRA_IDEAL: Piece = { title: "Tetra's Authority Ideal", level: '+5', rows: [['Critical Chance', '+27.0%'], ['Critical Damage +2', '+10.5%'], ['Attack', '+5'], ['Ego Recovery +1', '+10'], ['Extra Damage +1', '+6%']] };
const TETRA_SUPPRESSION: Piece = { title: "Tetra's Authority Suppression", level: '+5', rows: [['Defense', '+22'], ['Attack +2', '+18'], ['Health +1', '+22'], ['Critical Chance +1', '+3.7%'], ['Extra Damage', '+2.9%']] };

const RED: [number, number, number] = [230, 70, 100];

/**
 * `affinity`: the Affinity window's lines (no heart drawn when absent). `partner`: the Partners tab (name, level
 * line, passive line); absent = "Assign Partner".
 */
const ROSTER: { name: string; affinity?: [string, string][]; partner?: [string, string, string]; ego?: number; worn: Partial<Record<SlotId, Piece>> }[] = [
  { name: 'Rin', affinity: [['Attack', '+3']], partner: ['Lillian', 'Lv. 40/', 'Poltergeist Lv. 1'], ego: 1, worn: {} },
  { name: 'Olga', affinity: [['Attack', '+24'], ['Defense', '+7'], ['Health', '+21']], partner: ['Emilie', 'Lv. 60/', 'Prism Lv. 5'], ego: 6, worn: { shock: SANGUINE_SHOCK, ideal: TETRA_IDEAL } },
  { name: 'Owen', worn: { suppression: TETRA_SUPPRESSION } },
];

class FakeDetails {
  index = 0;
  tab: 'stats' | 'partners' | 'fragments' | 'panel' | 'affinity' | 'ego' = 'fragments';
  /** The Affinity level written on the heart (2026-10-25); null = not readable, so the window is used. */
  heartLevel: number | null = null;
  /** The heart opens the Affinity window / its X closes it. */
  affinityOpens = true;
  affinityCloses = true;
  /** The next N clicks on the heart / on a tab are lost by the game (clicked during an animation). */
  lostHeartClicks = 0;
  lostTabClicks = 0;
  /** The next N clicks on the Affinity window's X are ignored (the window was still opening). */
  lostCloseClicks = 0;
  /** The next N clicks on the next-portrait column are lost by the game. */
  lostPortraitClicks = 0;
  /** After the Memory Fragments tab shows, this many reads still show only the first worn circle (the circles fade in). */
  circlesFade = 0;
  private circlesFading = 0;
  /** Slots whose worn piece is Rare (blue). */
  rareSlots: SlotId[] = [];
  /** Reads that still show the switch animation after clicking the next portrait (Cassius). */
  slowSwitch = 0;
  private switching = 0;
  panelSlot: SlotId | null = null;
  /** Stats-tab reads after switching character that show the name before the Affinity heart. */
  heartLate = 0;
  private heartHidden = 0;
  /** The next N Stats-tab reads show only the first digit of the heart number (half drawn after a character switch). */
  heartPartial = 0;
  /** Reads of the Affinity window that show its title before its bonus lines. */
  affinityFade = 0;
  private affinityFading = 0;
  /** Reads of a freshly opened panel that show its header while the piece is still fading in. */
  fadeIn = 0;
  private fading = 0;
  /** The Nth slot click of the run (1 = the first) shows a mis-read stat label ("He th +2", as live at 1600x900) on its first read only. */
  garbleAtSlotClick = 0;
  private slotClicks = 0;
  private garble = 0;
  lastInput = 1000;
  /** The player moves the mouse before the next check. */
  userMoves = false;
  /** After the player touched the mouse the next read has one extra text (a hover or animation under the cursor): the game itself did not change. */
  noiseAfterTouch = false;
  private noise = 0;
  /** How long ago the player last touched the mouse or keyboard, as the input check reports it. */
  idleMs = 0;
  clicks: { x: number; y: number }[] = [];
  onClick: ((n: number) => void) | null = null;
  readonly win: ScanWindow = { hwnd: '7', exists: true, title: 'Chaos Zero Nightmare', process: 'CZN', client: { x: 0, y: 0, width: 2560, height: 1440 }, elevated: 'no' };

  selY = () => Math.min(215 + 168 * this.index, 1118);

  column() {
    const h = 1240;
    const data = Buffer.alloc(4 * h, 230);
    for (const y of [this.selY() - 78, this.selY() + 78]) for (let r = -1; r <= 1; r++) data.fill(60, (y - 100 + r) * 4, (y - 100 + r) * 4 + 4);
    return { width: 4, height: h, data: data.toString('base64') };
  }

  reply(panelRequest: boolean): ScreenReadReply & { ms: number } {
    const c = ROSTER[this.index];
    const texts: Record<string, string> = {};
    const colors: Record<string, [number, number, number]> = {};
    if (this.switching > 0) {
      this.switching--;
      return { width: 2560, height: 1440, texts: { title: '' }, colors, ms: 1 };
    }
    if (this.tab === 'affinity') {
      texts.atab = 'Affinity Bonus';
      if (this.affinityFading > 0) {
        this.affinityFading--;
        return { width: 2560, height: 1440, texts, colors, ms: 1 };
      }
      c.affinity!.forEach(([l, v], i) => Object.assign(texts, { [`alabel${i}`]: l, [`avalue${i}`]: v }));
      return { width: 2560, height: 1440, texts, colors, ms: 1 };
    }
    if (this.tab === 'panel') {
      texts.title = 'Memory Fragments';
      const p = c.worn[this.panelSlot!]!;
      if (panelRequest && this.fading > 0) {
        this.fading--;
        Object.assign(texts, { ptitle: p.title.slice(0, 4), plevel: '' });
      } else if (panelRequest) {
        Object.assign(texts, { ptitle: p.title, plevel: p.level, pbutton: 'Remove' });
        p.rows.forEach(([l, v], i) => Object.assign(texts, { [`plabel${i}`]: l, [`pvalue${i}`]: v }));
        if (this.garble > 0) {
          this.garble--;
          texts.plabel2 = 'He th +2';
        }
        colors.prarity = this.rareSlots.includes(this.panelSlot!) ? BLUE : ORANGE;
      }
      return { width: 2560, height: 1440, texts, colors, ms: 1 };
    }
    texts.title = 'Details';
    if (this.tab === 'ego') {
      // Ego Manifestation tab: dark tab pill and one gold star per level (no ego in the roster = a pill that is not dark, so nothing is read).
      const lv = c.ego;
      EGO.pillProbes.forEach((_, i) => (colors[`egoPill${i}`] = lv === undefined ? [226, 232, 237] : [51, 51, 51]));
      EGO.starProbes.forEach((_, i) => (colors[`egoStar${i}`] = i < (lv ?? 0) ? [247, 221, 44] : [182, 183, 185]));
      return { width: 2560, height: 1440, texts, colors, ms: 1 };
    }
    if (this.tab === 'partners') {
      texts.pcheck = c.partner ? 'Check Stats' : '';
      if (c.partner) Object.assign(texts, { pname: c.partner[0], plevel: c.partner[1], ppassive: c.partner[2] });
      else texts.passign = 'Assign Partner';
      return { width: 2560, height: 1440, texts, colors, ms: 1 };
    }
    if (this.tab === 'stats') {
      Object.assign(texts, { name: c.name, level: 'Lv. 60/' });
      if (c.affinity && this.heartLevel !== null) {
        texts.heartNum = texts.heartNum2 = String(this.heartLevel);
        if (this.heartPartial > 0) {
          this.heartPartial--;
          texts.heartNum = texts.heartNum2 = String(this.heartLevel).slice(0, 1);
        }
      }
      if (c.affinity && this.heartHidden > 0) this.heartHidden--;
      else if (c.affinity) AFFINITY.heartProbes.forEach((_, i) => (colors[`heart${i}`] = RED));
    } else {
      texts.viewDetails = 'View Details';
      const partial = this.circlesFading > 0;
      if (partial) this.circlesFading--;
      const firstWorn = (Object.keys(DETAILS.circles) as SlotId[]).find((x) => c.worn[x]);
      for (const slot of Object.keys(DETAILS.circles) as SlotId[]) for (let i = 0; i < 4; i++) colors[`ring_${slot}_${i}`] = c.worn[slot] && (!partial || slot === firstWorn) ? WARM : GREY;
    }
    return { width: 2560, height: 1440, texts, colors, bitmaps: { column: this.column() }, ms: 1 };
  }

  click(x: number, y: number) {
    this.clicks.push({ x, y });
    this.lastInput += 10;
    const near = (p: { x: number; y: number }, r = 60) => Math.abs(p.x - x) < r && Math.abs(p.y - y) < r;
    if (this.tab === 'affinity') {
      if (!near(AFFINITY.close)) throw new Error(`Click at ${x},${y} on the Affinity window, not its X.`);
      if (this.lostCloseClicks > 0) this.lostCloseClicks--;
      else if (this.affinityCloses) this.tab = 'stats';
    } else if (this.tab === 'stats' && near(AFFINITY.heart)) {
      if (!ROSTER[this.index].affinity) throw new Error('Clicked a heart that is not there.');
      if (this.lostHeartClicks > 0) this.lostHeartClicks--;
      else if (this.affinityOpens) {
        this.tab = 'affinity';
        this.affinityFading = this.affinityFade;
      }
    } else if (near(DETAILS.backArrow)) {
      if (this.tab === 'panel') this.tab = 'fragments';
    } else if (near(DETAILS.tabs.stats) || near(DETAILS.tabs.memoryFragments) || near(DETAILS.tabs.partners) || near(DETAILS.tabs.egoManifestation)) {
      if (this.lostTabClicks > 0) this.lostTabClicks--;
      else {
        this.tab = near(DETAILS.tabs.stats) ? 'stats' : near(DETAILS.tabs.partners) ? 'partners' : near(DETAILS.tabs.egoManifestation) ? 'ego' : 'fragments';
        if (this.tab === 'fragments') this.circlesFading = this.circlesFade;
      }
    }
    else if (x < 200 && y > this.selY() + 60) {
      if (this.lostPortraitClicks > 0) {
        this.lostPortraitClicks--;
        this.onClick?.(this.clicks.length);
        return;
      }
      this.index = Math.min(this.index + 1, ROSTER.length - 1);
      this.switching = this.slowSwitch;
      this.heartHidden = this.heartLate;
    }
    else if (this.tab === 'fragments' || this.tab === 'panel') {
      const slot = (Object.entries(DETAILS.circles) as [SlotId, { x: number; y: number }][]).find(([, p]) => near(p, 100))?.[0];
      if (!slot) throw new Error(`Click at ${x},${y} hit nothing the scan should click.`);
      if (!ROSTER[this.index].worn[slot]) throw new Error(`The scan clicked an empty ${slot} slot.`);
      if (this.tab === 'fragments') this.fading = this.fadeIn;
      this.tab = 'panel';
      this.panelSlot = slot;
      if (++this.slotClicks === this.garbleAtSlotClick) this.garble = 1;
    } else throw new Error(`Unexpected click at ${x},${y} on ${this.tab}.`);
    this.onClick?.(this.clicks.length);
  }

  drag(..._p: number[]) {
    throw new Error('The equipment pass never scrolls.');
  }

  api(): CznoApi['scan'] {
    const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
    return {
      drag: (_h, _w, _hh, x1, y1, x2, y2) => {
        this.drag(x1, y1, x2, y2);
        return ok({ status: 'ok', lastInput: this.lastInput });
      },
      selfElevated: () => ok('no'),
      pickWindow: () => ok(this.win),
      window: () => ok(this.win),
      begin: () => ok(undefined),
      end: () => ok(undefined),
      read: (req) => {
        const r = this.reply(req.regions.some((x) => x.key === 'ptitle'));
        if (this.noise > 0) {
          this.noise--;
          r.texts.hover = 'x';
        }
        return ok(r);
      },
      input: () => {
        if (this.userMoves) {
          this.lastInput += 5000;
          this.userMoves = false;
          if (this.noiseAfterTouch) this.noise = 1;
        }
        return ok({ lastInput: this.lastInput, now: this.lastInput + this.idleMs, cursor: { x: 0, y: 0 } });
      },
      click: (_h, _w, _hh, x, y) => {
        this.click(x, y);
        return ok({ status: 'ok', lastInput: this.lastInput });
      },
      selfTest: () => ok(''),
      focusApp: () => Promise.resolve(),
      restartAsAdmin: () => ok(undefined),
    };
  }
}

let game: FakeDetails;
beforeEach(() => {
  game = new FakeDetails();
  setEquipScanDeps({ api: game.api(), sleep: async () => undefined, now: () => '2026-10-13T00:00:00.000Z' });
  useEquipScan.getState().clear();
});

describe('equipment pass', () => {
  it('walks the character list, reads every worn piece and stops at the end', async () => {
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/end of the list/);
    expect(s.characters.map((c) => c.characterId)).toEqual(['rin', 'olga', 'owen']);
    expect(s.characters[0]).toMatchObject({ filled: [], pieces: [], level: 60 });
    const olga = s.characters[1];
    expect(olga.filled.sort()).toEqual(['ideal', 'shock']);
    expect(olga.pieces.every((p) => p.problems.length === 0)).toBe(true);
    expect(olga.pieces.find((p) => p.slot === 'shock')?.draft).toMatchObject({ setId: 'sanguine-thorn', mainStat: { stat: 'atkFlat', value: 22 } });
    expect(s.characters[2].pieces.map((p) => p.draft?.mainStat.stat)).toEqual(['defFlat']);
  });

  it('pauses when the player uses the mouse, and picks up again', async () => {
    game.onClick = (n) => {
      if (n === 4) game.userMoves = true;
    };
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/mouse or keyboard/);
    game.onClick = null;
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('waits for the game to come back to the front, checks the screen is unchanged and carries on (2026-11-20)', async () => {
    const api = game.api();
    let calls = 0;
    const away: number[] = [];
    setEquipScanDeps({
      api: {
        ...api,
        input: async () => {
          const r = await api.input();
          return r.ok ? { ok: true as const, result: { ...r.result, now: r.result.lastInput + 5000 } } : r;
        },
        click: async (...args: Parameters<typeof api.click>) => {
          // The fifth click finds the game away from the front: nothing is sent.
          if (++calls === 5) {
            away.push(calls);
            return { ok: true as const, result: { status: 'not-foreground', lastInput: game.lastInput } };
          }
          return api.click(...args);
        },
      },
      sleep: async () => undefined,
      now: () => '2026-10-13T00:00:00.000Z',
    });
    await useEquipScan.getState().start(gd);
    expect(away).toHaveLength(1);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('a hover or animation after the player touched the mouse is not "a different screen" (run 3, 2026-11-22: only switched windows)', async () => {
    game.idleMs = 3000;
    game.noiseAfterTouch = true;
    game.onClick = (n) => {
      if (n === 4) game.userMoves = true;
    };
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('waits until the player lets go of the mouse, checks the screen and carries on without ending the run (2026-11-20)', async () => {
    game.idleMs = 3000;
    game.onClick = (n) => {
      if (n === 4) game.userMoves = true;
    };
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('ends the run after the player touched the mouse more than three times (2026-11-20)', async () => {
    game.idleMs = 3000;
    game.onClick = (n) => {
      if (n === 3 || n === 6 || n === 9 || n === 12) game.userMoves = true;
    };
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/You touched the mouse or keyboard more than 3 times in this run/);
  });

  it('clicks from slot to slot and presses back only once per character', async () => {
    await useEquipScan.getState().start(gd);
    const near = (p: { x: number; y: number }) => (c: { x: number; y: number }) => Math.abs(c.x - p.x) < 60 && Math.abs(c.y - p.y) < 60;
    // Olga (2 pieces) and Owen (1 piece) each need one back press; Rin (none) needs none.
    expect(game.clicks.filter(near(DETAILS.backArrow))).toHaveLength(2);
    // The open tab stays when the character changes: one Stats and one Memory Fragments click each,
    // plus one Stats click at the end, where the name not changing marks the end of the list.
    expect(game.clicks.filter(near(DETAILS.tabs.stats))).toHaveLength(4);
    expect(game.clicks.filter(near(DETAILS.tabs.memoryFragments))).toHaveLength(3);
  });

  it('reads a slot panel again when its first read has a mis-read label (run 2, 2026-11-22: "He th +2" at 1600x900)', async () => {
    game.garbleAtSlotClick = 2;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    for (const c of s.characters) for (const p of c.pieces) expect(p.problems, `${c.name} ${p.slot}`).toEqual([]);
  });

  it('waits for the first panel to finish fading in before reading it (Khalipe, only slot IV, Tauri 2026-10-19)', async () => {
    game.fadeIn = 2;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    for (const c of s.characters) for (const p of c.pieces) expect(p.problems, `${c.name} ${p.slot}`).toEqual([]);
    expect(s.characters[2].pieces.map((p) => p.draft?.mainStat.stat)).toEqual(['defFlat']);
  });

  it('reads every filled slot even while the circles are still fading in (live test 2026-11-21)', async () => {
    game.circlesFade = 3;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters[1].filled.sort()).toEqual(['ideal', 'shock']);
    expect(s.characters[1].pieces.map((p) => p.slot).sort()).toEqual(['ideal', 'shock']);
    expect(s.characters[1].pieces.every((p) => p.problems.length === 0)).toBe(true);
  });

  it('keeps clicking a tab the game ignores several times before giving up', async () => {
    game.lostTabClicks = 4;
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('does not take a lost next-portrait click for the end of the list', async () => {
    game.lostPortraitClicks = 2;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters.map((c) => c.characterId)).toEqual(['rin', 'olga', 'owen']);
  });

  it('stops with a message when a tab never answers, after a bounded number of clicks', async () => {
    game.lostTabClicks = 999;
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/Expected/);
    expect(game.clicks.length).toBeLessThan(40);
  });

  it('keeps what the two heart reads gave when the Affinity level cannot be read, and nothing when it can', async () => {
    await useEquipScan.getState().start(gd);
    const olga = useEquipScan.getState().characters.find((c) => c.characterId === 'olga')!;
    expect(olga.affinityLevel ?? null).toBeNull();
    expect(olga.affinityReads).toEqual(['', '', '']);
    useEquipScan.getState().clear();
    game = new FakeDetails();
    game.heartLevel = 23;
    setEquipScanDeps({ api: game.api(), sleep: async () => undefined, now: () => 'x' });
    await useEquipScan.getState().start(gd);
    const again = useEquipScan.getState().characters.find((c) => c.characterId === 'olga')!;
    expect(again.affinityLevel).toBe(23);
    expect(again.affinityReads).toBeUndefined();
  });

  it('does not accept a half-drawn heart number that both reads agree on (live test 2026-11-21: 21 read as 2)', async () => {
    game.heartLevel = 23;
    game.heartPartial = 1;
    await useEquipScan.getState().start(gd);
    const olga = useEquipScan.getState().characters.find((c) => c.characterId === 'olga')!;
    expect(olga.affinityLevel).toBe(23);
  });

  it('waits for a character that is slow to switch in instead of stopping (Cassius)', async () => {
    game.slowSwitch = 2;
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('logs a stop with the picture of the screen, and stops once its patience runs out', async () => {
    const logged: { message: string; png: string | null }[] = [];
    const api = game.api();
    game.slowSwitch = 40; // longer than the 3.5 s patience
    setEquipScanDeps({
      api: { ...api, read: (req) => (req.snapshot ? Promise.resolve({ ok: true as const, result: { width: 2560, height: 1440, texts: {}, colors: {}, snapshot: 'data:image/png;base64,AAAA', ms: 1 } }) : api.read(req)) },
      sleep: async () => undefined,
      now: () => 'x',
      log: async (e, png) => void logged.push({ message: e.message, png }),
    });
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/unexpected screen appeared after choosing the next character/);
    expect(logged).toHaveLength(1);
    expect(logged[0].png).toBe('data:image/png;base64,AAAA');
  });

  it("reads each character's Affinity bonus and closes the window with its X", async () => {
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    // A stat without a line yet counts as 0; no heart, nothing read.
    expect(s.characters.map((c) => c.affinity)).toEqual([{ atk: 3, def: 0, hp: 0 }, { atk: 24, def: 7, hp: 21 }, null]);
    const near = (p: { x: number; y: number }) => (c: { x: number; y: number }) => Math.abs(c.x - p.x) < 60 && Math.abs(c.y - p.y) < 60;
    expect(game.clicks.filter(near(AFFINITY.heart))).toHaveLength(2);
    expect(game.clicks.filter(near(AFFINITY.close))).toHaveLength(2);
  });

  it('reads the Affinity level on the heart and takes the bonus from the game table, without clicking the heart (2026-10-25)', async () => {
    game.heartLevel = 23;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    const t = gd.gameTables!.affinity[23];
    expect(s.characters[1].affinityLevel).toBe(23);
    expect(s.characters[1].affinity).toEqual({ atk: t[0], def: t[1], hp: t[2] });
    const near = (p: { x: number; y: number }) => (c: { x: number; y: number }) => Math.abs(c.x - p.x) < 60 && Math.abs(c.y - p.y) < 60;
    expect(game.clicks.filter(near(AFFINITY.heart))).toHaveLength(0);
  });

  it("reads each character's partner from the Partners tab: name, level, Ego (passive Lv - 1); none = Assign Partner", async () => {
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters.map((c) => c.partner)).toEqual([
      { partnerId: 'lillian', level: 40, promotion: null, ego: 0 },
      { partnerId: 'emilie', level: 60, promotion: null, ego: 4 },
      null,
    ]);
  });

  it('reads the Ego level from the gold stars on the Ego Manifestation tab; unreadable stays unknown and the pass carries on (2026-11-21)', async () => {
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    // Owen has no ego tab in the fake (pill not dark): unknown, not 0
    expect(s.characters.map((c) => c.ego)).toEqual([1, 6, null]);
    expect(s.characters[2].pieces).toHaveLength(1); // the pass still went on to the Memory Fragments tab
  });

  it('never clicks the sort drop-down, the sort arrows or the circular arrow, and refuses to if asked (2026-11-21)', async () => {
    await useEquipScan.getState().start(gd);
    for (const c of game.clicks) expect(neverClickAt(c), `${c.x},${c.y}`).toBeNull();
    expect(neverClickAt({ x: 194, y: 1200 })).toContain('sort drop-down');
    expect(neverClickAt({ x: 366, y: 1200 })).toContain('arrows');
    expect(neverClickAt({ x: 552, y: 1198 })).toBeNull(); // the Filter button is a different, allowed spot
    expect(neverClickAt(FRAGMENT_LIST.equipButton)).toBeNull();
    for (const cell of FRAGMENT_LIST.cells) expect(neverClickAt(cell)).toBeNull();
  });

  it('waits for a late heart and for the bonus lines to fade in (Rin and Fei were skipped, 2026-10-19)', async () => {
    game.heartLate = 2;
    game.affinityFade = 2;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters.map((c) => c.affinity)).toEqual([{ atk: 3, def: 0, hp: 0 }, { atk: 24, def: 7, hp: 21 }, null]);
  });

  it('presses the Affinity window X again when the first press was ignored (2491x1401 live finding)', async () => {
    game.lostCloseClicks = 1;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(game.clicks.filter((c) => Math.abs(c.x - AFFINITY.close.x) < 60 && Math.abs(c.y - AFFINITY.close.y) < 60).length).toBeGreaterThanOrEqual(3);
  });

  it('carries on without Affinity when the window does not open', async () => {
    game.affinityOpens = false;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters.map((c) => c.affinity)).toEqual([null, null, null]);
    expect(s.characters[1].pieces).toHaveLength(2);
  });

  it('clicks the heart once more when the first click was lost, and still reads the Affinity bonus', async () => {
    game.lostHeartClicks = 1;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters.map((c) => c.affinity)).toEqual([{ atk: 3, def: 0, hp: 0 }, { atk: 24, def: 7, hp: 21 }, null]);
  });

  it('clicks a tab once more when the game lost the click (log of 2026-10-17)', async () => {
    game.lostTabClicks = 1;
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().characters).toHaveLength(3);
  });

  it('lists a Rare piece as skipped instead of taking it (only Legendary pieces are read)', async () => {
    game.rareSlots = ['ideal'];
    await useEquipScan.getState().start(gd);
    const olga = useEquipScan.getState().characters[1];
    const ideal = olga.pieces.find((p) => p.slot === 'ideal')!;
    expect(ideal.draft).toBeNull();
    expect(ideal.problems.join(' ')).toMatch(/Rare piece in Ideal: skipped, only Legendary pieces are read/);
    expect(olga.pieces.find((p) => p.slot === 'shock')!.draft).not.toBeNull();
  });

  it('stops and asks for ESC when the Affinity window does not close, without clicking anything else', async () => {
    game.affinityCloses = false;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/press ESC/);
    const last = game.clicks.at(-1)!;
    expect(Math.abs(last.x - AFFINITY.close.x) < 60 && Math.abs(last.y - AFFINITY.close.y) < 60).toBe(true);
  });

  it('reads only the name and level on the Stats tab', async () => {
    const asked = new Set<string>();
    const api = game.api();
    setEquipScanDeps({ api: { ...api, read: (req) => (req.regions.forEach((r) => asked.add(r.key)), api.read(req)) }, sleep: async () => undefined, now: () => 'x' });
    await useEquipScan.getState().start(gd);
    expect(asked.has('name') && asked.has('level')).toBe(true);
    expect([...asked].filter((k) => /^s(label|value)\d$/.test(k))).toEqual([]);
  });

  it('says where to continue from when the player interrupts', async () => {
    let n = 0;
    game.onClick = () => {
      // After Rin is read and the scan moves on, the player touches the mouse.
      if (++n === 6) game.userMoves = true; // 6: Stats, heart, X, Partners, Ego, Memory Fragments
    };
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/Stats tab of Rin/);
  });

  it('stops instead of clicking when an unexpected screen is showing', async () => {
    const api = game.api();
    setEquipScanDeps({ api: { ...api, read: () => Promise.resolve({ ok: true as const, result: { width: 2560, height: 1440, texts: { title: 'Storage' }, colors: {}, ms: 1 } }) }, sleep: async () => undefined });
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/In the game, open a character \(Combatants → a character\)/);
    expect(game.clicks).toHaveLength(0);
  });
});

describe('checking one character (guided equipping)', () => {
  it("reads only the open character's pieces and stops without moving to the next one", async () => {
    game.index = 1;
    await useEquipScan.getState().check(gd, 'olga');
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/Checked Olga's 2 worn pieces/);
    expect(s.checked?.characterId).toBe('olga');
    expect(s.checked?.pieces.map((p) => p.slot).sort()).toEqual(['ideal', 'shock']);
    // Not added to the equipment pass list, and no portrait was clicked.
    expect(s.characters).toHaveLength(0);
    expect(game.index).toBe(1);
    expect(game.clicks.some((c) => c.x < 200 && c.y > 150)).toBe(false);
  });

  it('reads the character that is open when it is not the one asked for, says so, and records nothing as the answer (2026-11-20)', async () => {
    game.index = 0;
    await useEquipScan.getState().check(gd, 'olga');
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/The game shows Rin, not Olga, so I read Rin .*open Olga, then press Check again/);
    // Rin's data is kept with the other characters read; the answer for Olga stays empty.
    expect(s.checked).toBeNull();
    expect(s.characters.map((c) => c.characterId)).toEqual(['rin']);
  });

  it('carries on from where it is after a pause, without reading the characters it already read again (2026-11-20)', async () => {
    let n = 0;
    setEquipScanDeps({ api: game.api(), sleep: async () => undefined, now: () => `read-${++n}` });
    game.onClick = (count) => {
      if (count === 10) game.userMoves = true;
    };
    await useEquipScan.getState().start(gd);
    expect(useEquipScan.getState().status).toBe('paused');
    const before = useEquipScan.getState().characters.map((c) => [c.characterId, c.at]);
    expect(before.length).toBeGreaterThan(0);
    expect(before.length).toBeLessThan(3);
    game.onClick = null;
    await useEquipScan.getState().start(gd);
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.characters).toHaveLength(3);
    // Characters read before the pause keep their original read; they were passed over, not read again.
    for (const [id, at] of before) expect(s.characters.find((c) => c.characterId === id)?.at, String(id)).toBe(at);
  });

  it('starts a new full pass after a finished one, reading everyone again (2026-11-20)', async () => {
    let n = 0;
    setEquipScanDeps({ api: game.api(), sleep: async () => undefined, now: () => `read-${++n}` });
    await useEquipScan.getState().start(gd);
    const first = useEquipScan.getState().characters.map((c) => c.at);
    expect(useEquipScan.getState().status).toBe('finished');
    game.index = 0;
    await useEquipScan.getState().start(gd);
    const second = useEquipScan.getState().characters.map((c) => c.at);
    expect(useEquipScan.getState().status).toBe('finished');
    expect(second.every((at) => !first.includes(at))).toBe(true);
  });
});

/** After the last slot, Equip for me reads back only the slots it changed (here the Shock slot): one click per slot circle read. */
const CHECK_AFTER = ['circle shock'];

/** Equip for me's clicks that set the game's filter to `sets` (in the Select set list's order). */
const filterClicks = (sets: string[]) => ['filter', 'filter reset', 'set select', ...sets.map((id) => `set ${id}`), 'apply', 'filter close'];

/** The Memory Fragments list screen: one list per slot, a worn piece per slot, the Equip / Remove button. */
class FakeList {
  /** Equip for me starts on the Details page's Stats tab (name check), then opens Memory Fragments. */
  screen: 'stats' | 'fragments' | 'list' = 'stats';
  shownName = 'Olga';
  slot: SlotId = 'shock';
  selected = 0;
  worn: Partial<Record<SlotId, Piece>> = {};
  lists: Partial<Record<SlotId, Piece[]>> = {};
  filterOpen = false;
  /** Pressing Equip opens a confirmation instead of equipping. */
  confirmation = false;
  /** The game's swap window ("equipped by <name>, equip it instead?") after Equip; open while swapOpen. */
  swapOwner: string | null = null;
  swapOpen = false;
  /** Reads that show a blank in-between frame after clicking a slot circle (an empty slot, Amir). */
  blankAfterCircle = 0;
  private blank = 0;
  /** Reads after clicking a slot circle in which the list's pieces have not drawn in yet. */
  cellsLagAfterCircle = 0;
  private lag = 0;
  lastInput = 1000;
  clicks: { x: number; y: number; what: string }[] = [];
  readonly win: ScanWindow = { hwnd: '8', exists: true, title: 'Chaos Zero Nightmare', process: 'CZN', client: { x: 0, y: 0, width: 2560, height: 1440 }, elevated: 'no' };

  /** A grade, attribute or lock filter the panel does not show: hides the Sanguine Thorn pieces until Reset clears it. */
  hiddenByOtherFilter = false;
  list = () =>
    (this.lists[this.slot] ?? [])
      .filter((p) => !(this.hiddenByOtherFilter && p.title.startsWith('Sanguine')))
      .filter((p) => !this.filterSets.length || this.filterSets.some((id) => p.title.startsWith(gd.setById[id].name)));
  /**
   * The game's filter (screenshots 160-166): the panel, the Select set dialog (two sets per row, four rows in
   * view, cards 172 apart from y 238; a picked card is white) and the sets applied to the list.
   */
  filterSets: string[] = [];
  dialogOpen = false;
  dialogSets: string[] = gd.sets.map((x) => x.id);
  picked = new Set<string>();
  dialogRow = 0;
  lastPicked: string | null = null;
  /** After a card click the footer text stays stale for this many reads (the picked state is already right). */
  descLag = 0;
  private descLagLeft = 0;
  /** Clicking Reset in the panel does nothing (to test the stop). */
  resetBroken = false;
  cardAt = (column: number, top: number) => {
    const row = Math.round((top - 238) / 172) + this.dialogRow;
    return Math.abs(238 + 172 * (row - this.dialogRow) - top) < 20 ? this.dialogSets[row * 2 + column] ?? null : null;
  };
  dialogReply(req?: ScreenReadRequest): ScreenReadReply & { ms: number } {
    const lagging = this.descLagLeft > 0;
    if (lagging) this.descLagLeft--;
    const texts: Record<string, string> = { dialogTitle: 'Select set', setDesc: this.lastPicked && !lagging ? gd.setById[this.lastPicked].name : 'Displays the Set Effects of the currently selected Memory Fragments.' };
    const span = SET_FILTER.gridBottom - SET_FILTER.gridTop;
    const bitmaps: NonNullable<ScreenReadReply['bitmaps']> = {};
    for (const column of [0, 1]) {
      const rows = new Uint8Array(span).fill(233);
      for (let r = 0; r * 2 + column < this.dialogSets.length; r++) {
        const top = 238 + 172 * (r - this.dialogRow) - SET_FILTER.gridTop;
        const id = this.dialogSets[r * 2 + column];
        for (let y = Math.max(0, top); y < Math.min(span, top + 147); y++) rows[y] = this.picked.has(id) ? 255 : 210;
      }
      bitmaps[`setcol${column}`] = { width: 1, height: span, data: btoa(String.fromCharCode(...rows)) };
    }
    for (const r of req?.regions ?? []) {
      if (!r.key.startsWith('setname')) continue;
      const id = this.cardAt(r.rect.left > 1400 ? 1 : 0, r.rect.top - SET_FILTER.nameTop);
      texts[r.key] = id ? gd.setById[id].name : '';
    }
    return { width: 2560, height: 1440, texts, colors: {}, bitmaps, ms: 1 };
  }
  shown = (): { piece: Piece | null; worn: boolean } => {
    if (this.selected < 0) return { piece: this.worn[this.slot] ?? null, worn: true };
    const p = this.list()[this.selected] ?? null;
    return { piece: p, worn: !!p && this.worn[this.slot] === p };
  };

  reply(req?: ScreenReadRequest): ScreenReadReply & { ms: number } {
    if (this.dialogOpen) return this.dialogReply(req);
    if (this.screen === 'stats') return { width: 2560, height: 1440, texts: { title: 'Details', name: this.shownName, level: 'Lv. 60/60' }, colors: {}, ms: 1 };
    if (this.screen === 'fragments') return { width: 2560, height: 1440, texts: { title: 'Details', viewDetails: 'View Details' }, colors: {}, ms: 1 };
    if (this.blank > 0) {
      this.blank--;
      return { width: 2560, height: 1440, texts: { title: '' }, colors: {}, ms: 1 };
    }
    const texts: Record<string, string> = { title: 'Memory Fragments', filterHeader: this.filterOpen ? 'Filter' : '' };
    if (this.filterOpen) this.filterSets.forEach((id, i) => (texts[`chip${i}`] = gd.setById[id].name));
    const colors: Record<string, [number, number, number]> = { filterButton: this.filterSets.length ? [239, 120, 41] : [255, 255, 255], prarity: ORANGE };
    if (this.swapOpen) {
      texts.swapMessage = `The corresponding fragment is equipped by ${this.swapOwner}. Would you like to equip it instead?`;
      colors.swapConfirm = [240, 120, 40];
    }
    const { piece, worn } = this.shown();
    if (piece) {
      // As in the game: Remove on the worn piece, Change when the slot holds another one, else Equip.
      Object.assign(texts, { ptitle: piece.title, plevel: piece.level, pbutton: worn ? 'Remove' : this.worn[this.slot] ? '~ Change' : '> Equip' });
      piece.rows.forEach(([l, v], i) => Object.assign(texts, { [`plabel${i}`]: l, [`pvalue${i}`]: v }));
    }
    const drawn = this.lag > 0 ? 0 : Math.min(15, this.list().length - this.offset * 3);
    if (this.lag > 0) this.lag--;
    FRAGMENT_LIST.cells.forEach((_, i) => FRAGMENT_LIST.cellProbes.forEach((_, j) => (colors[`cell${i}_${j}`] = i < drawn ? [200, 120, 80] : [235, 237, 242])));
    return { width: 2560, height: 1440, texts, colors, ms: 1 };
  }

  click(x: number, y: number) {
    this.lastInput += 10;
    const near = (p: { x: number; y: number }, r = 60) => Math.abs(p.x - x) < r && Math.abs(p.y - y) < r;
    const circle = (Object.entries(DETAILS.circles) as [SlotId, { x: number; y: number }][]).find(([, p]) => near(p, 100))?.[0];
    const cell = FRAGMENT_LIST.cells.findIndex((c) => near(c, 80));
    // The swap window covers the screen: while it is open, only its buttons can be clicked.
    if (this.swapOpen) {
      if (!near(SWAP_CONFIRM.confirm, 100)) throw new Error(`Clicked ${x},${y} under the swap window`);
      this.clicks.push({ x, y, what: 'confirm swap' });
      this.swapOpen = false;
      this.worn[this.slot] = this.shown().piece!;
      return;
    }
    if (this.dialogOpen) {
      if (near(SET_FILTER.apply)) {
        this.filterSets = this.dialogSets.filter((id) => this.picked.has(id));
        this.dialogOpen = false;
        this.clicks.push({ x, y, what: 'apply' });
      } else if (near(SET_FILTER.cancel)) {
        this.dialogOpen = false;
        this.clicks.push({ x, y, what: 'cancel' });
      } else {
        const column = SET_FILTER.columns.findIndex((c) => Math.abs(c.clickX - x) < 200);
        const id = column >= 0 ? this.cardAt(column, y - SET_FILTER.clickDy) : null;
        if (!id) throw new Error(`Clicked ${x},${y} in the Select set dialog`);
        if (this.picked.has(id)) this.picked.delete(id);
        else this.picked.add(id);
        this.lastPicked = id;
        this.descLagLeft = this.descLag;
        this.clicks.push({ x, y, what: `set ${id}` });
      }
      return;
    }
    if (this.filterOpen) {
      if (near(SET_FILTER.panelReset)) {
        if (!this.resetBroken) {
          this.filterSets = [];
          this.hiddenByOtherFilter = false;
        }
        this.clicks.push({ x, y, what: 'filter reset' });
      } else if (near(SET_FILTER.setSelect)) {
        this.dialogOpen = true;
        this.picked = new Set(this.filterSets);
        this.dialogRow = 0;
        this.lastPicked = null;
        this.clicks.push({ x, y, what: 'set select' });
      } else if (near(SET_FILTER.panelClose)) {
        this.filterOpen = false;
        this.clicks.push({ x, y, what: 'filter close' });
      } else throw new Error(`Clicked ${x},${y} in the filter panel`);
      return;
    }
    if (this.screen === 'list' && near(SET_FILTER.filterButton)) {
      this.filterOpen = true;
      this.clicks.push({ x, y, what: 'filter' });
      return;
    }
    if (this.screen === 'list' && near(DETAILS.backArrow, 60)) {
      this.screen = 'fragments';
      this.clicks.push({ x, y, what: 'back' });
      return;
    }
    if (this.screen === 'fragments' && near(DETAILS.tabs.stats, 100)) {
      this.screen = 'stats';
      this.clicks.push({ x, y, what: 'tab stats' });
      return;
    }
    if (this.screen === 'stats') {
      if (!near(DETAILS.tabs.memoryFragments, 100)) throw new Error(`Clicked ${x},${y} on the Stats tab`);
      this.screen = 'fragments';
      this.clicks.push({ x, y, what: 'tab fragments' });
      return;
    }
    if (circle) {
      this.screen = 'list';
      this.slot = circle;
      this.selected = this.worn[circle] ? -1 : 0;
      this.blank = this.blankAfterCircle;
      this.offset = 0;
      this.lag = this.cellsLagAfterCircle;
      this.clicks.push({ x, y, what: `circle ${circle}` });
    } else if (cell >= 0) {
      if (this.offset * 3 + cell >= this.list().length) throw new Error(`Clicked empty cell ${cell}`);
      this.selected = this.offset * 3 + cell;
      this.clicks.push({ x, y, what: `cell ${cell}` });
    } else if (near(FRAGMENT_LIST.equipButton, 100)) {
      const { piece, worn } = this.shown();
      if (!piece || worn) throw new Error('Pressed the button while it read Remove.');
      this.clicks.push({ x, y, what: 'equip' });
      if (this.swapOwner) this.swapOpen = true;
      else if (!this.confirmation) this.worn[this.slot] = piece;
    } else throw new Error(`Unexpected click at ${x},${y}`);
  }

  /** Rows scrolled off the top of the list (3 cells per row, 5 rows in view). */
  offset = 0;
  drags = 0;
  /** A list that jumps between its first and fifth screen instead of scrolling on (the loop the owner reported). */
  cycleScroll = false;
  drag(x1: number, y1: number, x2: number, y2: number) {
    this.drags++;
    this.lastInput += 10;
    if (this.dialogOpen) {
      const maxRow = Math.max(0, Math.ceil(this.dialogSets.length / 2) - 4);
      this.dialogRow = Math.min(maxRow, Math.max(0, this.dialogRow + Math.round((y1 - y2) / 172)));
      return;
    }
    if (this.cycleScroll) {
      this.offset = this.offset === 0 ? 4 : 0;
      return;
    }
    const rows = Math.round((y1 - y2) / 200);
    const maxOffset = Math.max(0, Math.ceil(this.list().length / 3) - 5);
    this.offset = Math.min(maxOffset, Math.max(0, this.offset + rows));
    void x1;
    void x2;
  }

  api(): CznoApi['scan'] {
    const ok = <T,>(result: T) => Promise.resolve({ ok: true as const, result });
    return {
      drag: (_h, _w, _hh, x1, y1, x2, y2) => {
        this.drag(x1, y1, x2, y2);
        return ok({ status: 'ok', lastInput: this.lastInput });
      },
      selfElevated: () => ok('no'),
      pickWindow: () => ok(this.win),
      window: () => ok(this.win),
      begin: () => ok(undefined),
      end: () => ok(undefined),
      read: (req) => ok(this.reply(req)),
      input: () => ok({ lastInput: this.lastInput, now: this.lastInput, cursor: { x: 0, y: 0 } }),
      click: (_h, _w, _hh, x, y) => {
        this.click(x, y);
        return ok({ status: 'ok', lastInput: this.lastInput });
      },
      selfTest: () => ok(''),
      focusApp: () => Promise.resolve(),
      restartAsAdmin: () => ok(undefined),
    };
  }
}

describe('equip for me', () => {
  const HEALERS_IDEAL: Piece = { title: "Healer's Journey Ideal", level: '+5', rows: [['Health', '25%'], ['Ego Recovery +1', '+10'], ['Health', '+10'], ['Attack +1', '+13'], ['Defense +2', '+12']] };
  const EXEC_SHOCK: Piece = { title: "Executioner's Tool Shock", level: '+5', rows: [['Attack', '+22'], ['Critical Damage +3', '+13.3%'], ['Attack +1', '+13'], ['Health', '+11'], ['Defense', '+5']] };
  /** The piece as the app knows it: exactly what the panel shows. */
  const asTarget = (p: Piece, slot: SlotId) => {
    const fake = new FakeList();
    fake.lists[slot] = [p];
    fake.slot = slot;
    fake.screen = 'list';
    return readListPanel(gd, fake.reply(), slot).draft!;
  };
  let list: FakeList;
  beforeEach(() => {
    list = new FakeList();
    list.lists = { shock: [TETRA_SHOCK_ALT, EXEC_SHOCK, SANGUINE_SHOCK], ideal: [TETRA_IDEAL] };
    list.worn = { ideal: TETRA_IDEAL };
    setEquipScanDeps({ api: list.api(), sleep: async () => undefined });
  });
  const TETRA_SHOCK_ALT: Piece = { title: "Tetra's Authority Shock", level: '+5', rows: [['Attack', '+22'], ['Health +2', '3.1%'], ['Health +1', '+22'], ['Defense +1', '2.1%'], ['Extra Damage', '+2.9%']] };

  it('retries an unreadable Cassius-style Ideal and equips only after the full stats match', async () => {
    list.worn = {};
    list.lists = { ideal: [HEALERS_IDEAL] };
    const api = list.api();
    let badReads = 0;
    setEquipScanDeps({ api: { ...api, read: async req => {
      const r = await api.read(req);
      if (r.ok && list.clicks.at(-1)?.what === 'cell 0' && badReads < 2) {
        badReads++;
        return { ...r, result: { ...r.result, texts: { ...r.result.texts, plabel1: '???' } } };
      }
      return r;
    } }, sleep: async () => undefined });
    await useEquipScan.getState().equipForMe(gd, 'olga', { ideal: asTarget(HEALERS_IDEAL, 'ideal') });
    expect(badReads).toBe(2);
    expect(useEquipScan.getState().equipped?.slots[0].outcome).toBe('equipped');
    expect(list.worn.ideal).toBe(HEALERS_IDEAL);
  });

  it('the error log names the character even when the run stops before the first slot (2026-11-23: "Character: ?")', async () => {
    list.worn = {};
    list.lists = { ideal: [HEALERS_IDEAL] };
    const api = list.api();
    const logs: { message: string; details?: string }[] = [];
    setEquipScanDeps({ api: { ...api, read: async () => ({ ok: false as const, error: 'no screen' }) }, log: async entry => { logs.push(entry); }, sleep: async () => undefined });
    await useEquipScan.getState().equipForMe(gd, 'olga', { ideal: asTarget(HEALERS_IDEAL, 'ideal') });
    expect(useEquipScan.getState().equipped).toBeNull();
    const entry = logs.find(l => l.details?.includes('Character:'));
    expect(entry?.details).toContain('Character: olga');
  });

  it('logs raw fields and parser errors for persistent unreadable candidates without equipping them', async () => {
    list.worn = {};
    list.lists = { ideal: [HEALERS_IDEAL] };
    const api = list.api();
    const logs: { message: string; details?: string }[] = [];
    setEquipScanDeps({ api: { ...api, read: async req => {
      const r = await api.read(req);
      return r.ok && list.clicks.at(-1)?.what === 'cell 0' ? { ...r, result: { ...r.result, texts: { ...r.result.texts, plabel1: '???' } } } : r;
    } }, log: async entry => { logs.push(entry); }, sleep: async () => undefined });
    await useEquipScan.getState().equipForMe(gd, 'olga', { ideal: asTarget(HEALERS_IDEAL, 'ideal') });
    expect(useEquipScan.getState().equipped?.slots[0].note).toContain('could not be read after retries');
    expect(logs.some(l => l.details?.includes('Unknown stat name') && l.details.includes('plabel1'))).toBe(true);
    expect(list.clicks.some(c => c.what === 'equip')).toBe(false);
  });

  it('finds each target in the list, presses Equip, checks it, and skips a piece already worn', async () => {
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/1 equipped, 1 already worn/);
    expect(s.equipped?.slots).toEqual([{ slot: 'shock', outcome: 'equipped' }, { slot: 'ideal', outcome: 'already' }]);
    expect(list.worn.shock).toBe(SANGUINE_SHOCK);
    // The filter is set once, on the first slot's list, and is kept for the next slot; Executioner's Tool is filtered out.
    expect(list.clicks.map((c) => c.what)).toEqual(['tab fragments', 'circle shock', ...filterClicks(['tetras-authority', 'sanguine-thorn']), 'cell 0', 'cell 1', 'equip', 'circle ideal', ...CHECK_AFTER]);
    expect(list.filterSets).toEqual(['tetras-authority', 'sanguine-thorn']);
  });

  it('checks what the character wears afterwards and says the build is on them (2026-11-20)', async () => {
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().message).toMatch(/1 equipped, 1 already worn\. Checked afterwards: every piece of the build is on Olga\./);
  });

  it('reads nothing back when every piece was already in place and read as the build\'s during the run (2026-11-20)', async () => {
    list.worn = { ideal: TETRA_IDEAL, shock: SANGUINE_SHOCK };
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/0 equipped, 2 already worn\. Every piece was already in place/);
    // The last click is the ideal slot being opened for the run; nothing is clicked afterwards.
    expect(list.clicks.at(-1)?.what).toBe('circle ideal');
  });

  it('looks at every slot when the slots it changed are not as in the build, and says which differ (2026-11-20)', async () => {
    const click = list.click.bind(list);
    let equipPressed = false;
    list.click = (x: number, y: number) => {
      click(x, y);
      const what = list.clicks.at(-1)?.what;
      if (what === 'equip') equipPressed = true;
      // After Equip the game shows another piece in the Shock slot when it is read back.
      if (equipPressed && what === 'circle shock') list.worn.shock = TETRA_SHOCK_ALT;
    };
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/Checked afterwards: .*Shock \(another piece\) is not as in the build\. Press Equip for me again/);
    // First only the changed slot, then every slot.
    const after = list.clicks.map((c) => c.what).slice(list.clicks.map((c) => c.what).lastIndexOf('equip') + 1);
    expect(after).toContain('circle suppression');
    expect(after.filter((w) => w.startsWith('circle')).length).toBeGreaterThan(CHECK_AFTER.length);
  });

  it('keeps a filter that already shows the build\'s sets instead of rebuilding it (2026-11-20)', async () => {
    list.filterSets = ['tetras-authority', 'sanguine-thorn'];
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().status).toBe('finished');
    const what = list.clicks.map((c) => c.what);
    expect(what.slice(0, 5)).toEqual(['tab fragments', 'circle shock', 'filter', 'filter close', 'cell 0']);
    expect(what).not.toContain('filter reset');
    expect(what).not.toContain('set select');
    expect(list.worn.shock).toBe(SANGUINE_SHOCK);
  });

  it('builds the filter fully when the game\'s filter shows other sets (2026-11-20)', async () => {
    list.filterSets = ['executioners-tool'];
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().status).toBe('finished');
    expect(list.clicks.map((c) => c.what)).toContain('filter reset');
    expect(list.filterSets).toEqual(['tetras-authority', 'sanguine-thorn']);
  });

  it('rebuilds a kept filter, with its Reset, when the piece is not found because another filter hides it (2026-11-20)', async () => {
    list.filterSets = ['sanguine-thorn'];
    list.hiddenByOtherFilter = true;
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.equipped?.slots).toEqual([{ slot: 'shock', outcome: 'equipped' }]);
    const what = list.clicks.map((c) => c.what);
    // First the kept filter was looked at, then (nothing found) the full routine ran and the slot was looked at again.
    expect(what.indexOf('filter close')).toBeLessThan(what.indexOf('filter reset'));
    expect(list.worn.shock).toBe(SANGUINE_SHOCK);
  });

  describe('progress that is remembered (2026-11-20)', () => {
    const store = new Map<string, string>();
    beforeEach(() => {
      store.clear();
      vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('passes over slots finished earlier for the same character and build, and says so', async () => {
      const targets = { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') };
      saveEquipProgress({ characterId: 'olga', key: equipTargetsKey(gd, targets), slots: { shock: 'equipped' }, at: Date.now() });
      list.worn = { ideal: TETRA_IDEAL, shock: SANGUINE_SHOCK };
      await useEquipScan.getState().equipForMe(gd, 'olga', targets);
      const s = useEquipScan.getState();
      expect(s.status).toBe('finished');
      expect(s.equipped?.slots[0]).toMatchObject({ slot: 'shock', outcome: 'equipped', note: expect.stringMatching(/done earlier/) });
      // The status starts with what is being continued, and so does the error log entry.
      expect(s.message).toMatch(/^Continuing: I Shock was done earlier\. Equip for me finished/);
      // The shock slot was not opened again; only the ideal slot was.
      expect(list.clicks.map((c) => c.what).filter((w) => w === 'circle shock').length).toBe(1 /* the check afterwards */);
    });

    it('ignores progress for another build, another character or older than a day', () => {
      const targets = { shock: asTarget(SANGUINE_SHOCK, 'shock') };
      const key = equipTargetsKey(gd, targets);
      saveEquipProgress({ characterId: 'olga', key, slots: { shock: 'equipped' }, at: 1_000_000 });
      expect(loadEquipProgress('olga', key, 1_000_000 + 1000)).toEqual({ shock: 'equipped' });
      expect(loadEquipProgress('rin', key, 1_000_000 + 1000)).toEqual({});
      expect(loadEquipProgress('olga', key + '|ideal:x', 1_000_000 + 1000)).toEqual({});
      expect(loadEquipProgress('olga', key, 1_000_000 + 25 * 60 * 60 * 1000)).toEqual({});
    });

    it('forgets the progress once the check afterwards finds the build on the character', async () => {
      const targets = { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') };
      await useEquipScan.getState().equipForMe(gd, 'olga', targets);
      expect(useEquipScan.getState().message).toMatch(/Checked afterwards: every piece/);
      expect(loadEquipProgress('olga', equipTargetsKey(gd, targets))).toEqual({});
    });
  });

  it('keeps a set it picked when the scroll shows it again (Selena, 2026-10-25)', async () => {
    // Four rows in view, three scrolled at a time: the set in the 4th row (index 6) is on both screens.
    const others = gd.sets.map((x) => x.id).filter((id) => id !== 'tetras-authority' && id !== 'sanguine-thorn');
    list.dialogSets = [...others.slice(0, 6), 'tetras-authority', ...others.slice(6, 19), 'sanguine-thorn', ...others.slice(19)];
    list.worn = {};
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().status).toBe('finished');
    expect(list.filterSets).toEqual(['tetras-authority', 'sanguine-thorn']);
    expect(list.clicks.filter((c) => c.what === 'set tetras-authority')).toHaveLength(1);
    expect(list.drags).toBeGreaterThan(1);
  });

  it('never clicks a set card twice because the footer text lagged (the owner, 2026-11-22: Healer Journey left grey with an orange outline)', async () => {
    list.descLag = 20; // the card is picked at once, the footer still shows the old text for 20 reads
    list.worn = {};
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().status).toBe('finished');
    expect(list.filterSets.sort()).toEqual(['sanguine-thorn', 'tetras-authority']);
    expect(list.clicks.filter((c) => c.what === 'set tetras-authority')).toHaveLength(1);
    expect(list.clicks.filter((c) => c.what === 'set sanguine-thorn')).toHaveLength(1);
  });

  it('stops without equipping when the filter does not reset', async () => {
    list.filterSets = ['executioners-tool'];
    list.resetBroken = true; // the panel's Reset leaves it picked: the dialog click clears it
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/The filter did not reset\. Nothing was equipped/);
    expect(list.clicks.at(-1)?.what).toBe('filter reset');
  });

  it("stops without equipping when the game's Select set list does not have a build set", async () => {
    list.dialogSets = gd.sets.map((x) => x.id).filter((id) => id !== 'sanguine-thorn');
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/has no Sanguine Thorn.*Nothing was equipped/);
    expect(list.clicks.map((c) => c.what)).toEqual(['tab fragments', 'circle shock', 'filter', 'filter reset', 'set select', 'cancel']);
    expect(list.drags).toBeGreaterThan(1);
  });

  it('waits out the blank frame after clicking a slot instead of stopping (Amir, log of 2026-10-17)', async () => {
    list.blankAfterCircle = 2;
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().status).toBe('finished');
    expect(useEquipScan.getState().message).toMatch(/1 equipped, 1 already worn/);
  });

  it("waits for the list's pieces to draw in before searching (Amir's empty slots, 5.0.3)", async () => {
    list.cellsLagAfterCircle = 6; // longer than the wait for a changed panel
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    expect(useEquipScan.getState().message).toMatch(/1 equipped, 1 already worn/);
  });

  it('presses Change when the slot already holds another piece (screenshot 142), and checks it', async () => {
    list.worn = { shock: EXEC_SHOCK, ideal: TETRA_IDEAL };
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.equipped?.slots).toEqual([{ slot: 'shock', outcome: 'equipped' }]);
    expect(list.worn.shock).toBe(SANGUINE_SHOCK);
    expect(list.clicks.map((c) => c.what)).toContain('equip');
  });

  // Distinct filler pieces, so every list cell reads differently.
  // Pieces of the target's set, so the game's set filter keeps them in the list.
  const filler = (i: number): Piece => ({ ...TETRA_SHOCK_ALT, title: "Executioner's Tool Shock", rows: [['Attack', `+${100 + i}`], ...TETRA_SHOCK_ALT.rows.slice(1)] });

  it('scrolls the list four rows at a time until it finds the piece (screenshots 042836/042840)', async () => {
    list.lists = { shock: [...Array.from({ length: 26 }, (_, i) => filler(i)), EXEC_SHOCK, filler(26), filler(27)] };
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(EXEC_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.equipped?.slots).toEqual([{ slot: 'shock', outcome: 'equipped' }]);
    expect(list.worn.shock).toBe(EXEC_SHOCK);
    // Piece 27 is in row 9: one drag of four rows (rows 5-9 in view) brings it into view.
    expect(list.drags).toBe(1);
  });

  it('stops at the end of a long list when the piece is not there', async () => {
    list.lists = { shock: Array.from({ length: 30 }, (_, i) => filler(i)) };
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(EXEC_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.equipped?.slots.map((x) => x.outcome)).toEqual(['not-found']);
    expect(s.equipped?.slots[0].note).toMatch(/screens of the list/);
    // 30 pieces = 10 rows: 5 in view, then +4 and +1 (the end), then one drag that no longer moves.
    expect(list.drags).toBe(3);
  });

  it('does not read the pieces a scroll shows again (run 2, 2026-11-22: live the list repeated one row per screen and 12 pieces at the end)', async () => {
    list.lists = { shock: Array.from({ length: 30 }, (_, i) => filler(i)) };
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(EXEC_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.equipped?.slots.map((x) => x.outcome)).toEqual(['not-found']);
    // Every piece is looked at once: 30 pieces, not the 45 the overlapping screens would count.
    expect(s.equipped?.slots[0].note).toMatch(/Not among the 30 pieces checked/);
    const cellClicks = list.clicks.filter((c) => c.what.startsWith('cell')).length;
    // 15 + (cell 0, the last shared cell, 12 new) + (cell 0, the last shared cell, 3 new) + cell 0 at the end = 35 (was 46).
    expect(cellClicks).toBeLessThanOrEqual(35);
    expect(list.drags).toBe(3);
  });

  it('still reads every cell when the shared row cannot be confirmed (a list that jumped further than four rows)', async () => {
    list.lists = { shock: Array.from({ length: 45 }, (_, i) => filler(i)) };
    const drag = list.drag.bind(list);
    // A scroll that moves five rows: cell 0 is then a piece never seen, so nothing may be skipped.
    list.drag = (x1: number, y1: number, x2: number, y2: number) => drag(x1, y1 + 200, x2, y2);
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(EXEC_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    // 15 pieces per screen, none shared: the screens read 15 + 15 + 15 (rows 0-4, 5-9, 10-14).
    expect(s.equipped?.slots[0].note).toMatch(/Not among the 45 pieces checked/);
  });

  it('stops with a clear message when the list goes round in circles instead of scrolling on (run 3 hard stop)', async () => {
    list.lists = { shock: Array.from({ length: 30 }, (_, i) => filler(i)) };
    list.cycleScroll = true;
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(EXEC_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/shows the same 15 pieces on screen 3 as on screen 1.*not moving on/);
    expect(list.drags).toBeLessThanOrEqual(3);
    expect(list.clicks.filter((c) => c.what === 'equip')).toHaveLength(0);
  });

  it('reports a piece that is not in the list and carries on', async () => {
    await useEquipScan.getState().equipForMe(gd, 'olga', { suppression: asTarget(TETRA_SUPPRESSION, 'suppression'), shock: asTarget(EXEC_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.equipped?.slots.map((x) => [x.slot, x.outcome])).toEqual([['shock', 'equipped'], ['suppression', 'not-found']]);
    expect(s.message).toMatch(/1 not found/);
  });

  it('checks from the fragment list without leaving it (the game filter stays)', async () => {
    list.screen = 'list';
    list.worn = { shock: SANGUINE_SHOCK, ideal: TETRA_IDEAL };
    await useEquipScan.getState().check(gd, 'olga');
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.message).toMatch(/2 worn pieces on the open fragment list/);
    expect(s.checked?.filled).toEqual(['shock', 'ideal']);
    expect(s.checked?.pieces.every((p) => p.draft && p.problems.length === 0)).toBe(true);
    expect(list.clicks.map((c) => c.what)).toEqual(['circle shock', 'circle suppression', 'circle denial', 'circle ideal', 'circle desire', 'circle imagination']);
  });

  it('checks the character on the Stats tab first and clicks nothing when another one is showing (the owner, 2026-10-23)', async () => {
    list.shownName = 'Rin';
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/The game shows Rin, not Olga/);
    expect(list.clicks).toHaveLength(0);
  });

  it('starts from the Memory Fragments tab: only the Stats tab is clicked before the name is checked (2026-11-20)', async () => {
    list.screen = 'fragments';
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    const what = list.clicks.map((c) => c.what);
    expect(what.slice(0, 3)).toEqual(['tab stats', 'tab fragments', 'circle shock']);
    expect(what.indexOf('equip')).toBeGreaterThan(what.indexOf('tab stats'));
    expect(list.worn.shock).toBe(SANGUINE_SHOCK);
  });

  it('starts from an open fragment list: back, then the Stats tab, then the name check (2026-11-20)', async () => {
    list.screen = 'list';
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    expect(useEquipScan.getState().status).toBe('finished');
    expect(list.clicks.map((c) => c.what).slice(0, 4)).toEqual(['back', 'tab stats', 'tab fragments', 'circle shock']);
  });

  it('clicks only navigation, and equips nothing, when the Stats tab shows another character (2026-11-20)', async () => {
    list.screen = 'fragments';
    list.shownName = 'Rin';
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/The game shows Rin, not Olga/);
    expect(list.clicks.map((c) => c.what)).toEqual(['tab stats']);
    expect(list.worn.shock).toBeUndefined();
  });

  it('stops when the filter panel does not close', async () => {
    const close = list.click.bind(list);
    list.click = (x, y) => (Math.abs(x - SET_FILTER.panelClose.x) < 60 && Math.abs(y - SET_FILTER.panelClose.y) < 60 ? void list.clicks.push({ x, y, what: 'filter close (ignored)' }) : close(x, y));
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock') });
    expect(useEquipScan.getState().status).toBe('paused');
    expect(useEquipScan.getState().message).toMatch(/did not close/);
    expect(list.clicks.some((c) => c.what === 'equip')).toBe(false);
  });

  it('stops when Equip does not equip (a confirmation), without clicking anything else', async () => {
    list.confirmation = true;
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock'), ideal: asTarget(TETRA_IDEAL, 'ideal') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('paused');
    expect(s.message).toMatch(/did not show it as equipped/);
    expect(list.clicks.at(-1)?.what).toBe('equip');
    expect(s.equipped?.slots).toEqual([expect.objectContaining({ slot: 'shock', outcome: 'stopped' })]);
  });
});

describe("equip for me: the game's swap confirmation (the owner, 2026-10-23)", () => {
  let list: FakeList;
  const asTarget = (p: Piece, slot: SlotId, equippedBy: string | null) => {
    const fake = new FakeList();
    fake.lists[slot] = [p];
    fake.slot = slot;
    fake.screen = 'list';
    return { ...readListPanel(gd, fake.reply(), slot).draft!, equippedBy };
  };
  beforeEach(() => {
    list = new FakeList();
    list.lists = { shock: [SANGUINE_SHOCK] };
    setEquipScanDeps({ api: list.api(), sleep: async () => undefined });
  });

  it('confirms taking the piece when the game names the character the app has it on', async () => {
    list.swapOwner = 'Haru';
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock', 'haru') });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.equipped?.slots).toEqual([{ slot: 'shock', outcome: 'equipped', note: 'Taken from Haru.' }]);
    expect(list.clicks.map((c) => c.what)).toEqual(['tab fragments', 'circle shock', ...filterClicks(['sanguine-thorn']), 'cell 0', 'equip', 'confirm swap', ...CHECK_AFTER]);
  });

  it('also confirms when the game names someone else, or the app thinks the piece is free (the owner: after an import the app may not know)', async () => {
    list.swapOwner = 'Nine';
    await useEquipScan.getState().equipForMe(gd, 'olga', { shock: asTarget(SANGUINE_SHOCK, 'shock', null) });
    const s = useEquipScan.getState();
    expect(s.status).toBe('finished');
    expect(s.equipped?.slots).toEqual([{ slot: 'shock', outcome: 'equipped', note: 'Taken from Nine.' }]);
    expect(list.clicks.map((c) => c.what)).toEqual(['tab fragments', 'circle shock', ...filterClicks(['sanguine-thorn']), 'cell 0', 'equip', 'confirm swap', ...CHECK_AFTER]);
  });
});

describe('equipment plan', () => {
  const frag = (id: string, over: Partial<Fragment>): Fragment => ({
    id,
    slot: 'shock',
    setId: 'sanguine-thorn',
    rarity: 'legendary',
    level: 5,
    mainStat: { stat: 'atkFlat', value: 22 },
    substats: [
      { stat: 'critDmg', value: 9.9 },
      { stat: 'egoRecovery', value: 6 },
      { stat: 'dotDmg', value: 3.1 },
      { stat: 'critRate', value: 3.7 },
    ],
    locked: false,
    favorite: false,
    equippedBy: null,
    reservedFor: null,
    tags: [],
    notes: '',
    source: { kind: 'import', at: 'x' },
    createdAt: 'x',
    updatedAt: 'x',
    ...over,
  });
  const draft = { slot: 'shock' as const, setId: 'sanguine-thorn', rarity: 'legendary' as const, level: 5, mainStat: { stat: 'atkFlat' as const, value: 22 }, substats: frag('t', {}).substats };

  it('matches worn pieces by stats, keeps the one already worn, adds unknown pieces and empties empty slots', () => {
    const inventory = [
      // hub-czn style values with hidden decimals still match what the screen shows
      frag('copy-a', { substats: [{ stat: 'critDmg', value: 9.94 }, { stat: 'egoRecovery', value: 6 }, { stat: 'dotDmg', value: 3.1 }, { stat: 'critRate', value: 3.7 }] }),
      frag('copy-b', { equippedBy: 'olga' }),
      frag('old-ideal', { slot: 'ideal', equippedBy: 'olga', mainStat: { stat: 'critRate', value: 27 } }),
    ];
    const plans = planEquipment(gd, inventory, [
      {
        characterId: 'olga',
        filled: ['shock', 'desire'],
        pieces: [
          { slot: 'shock', draft, problems: [] },
          { slot: 'desire', draft: { ...draft, slot: 'desire', mainStat: { stat: 'atkPct', value: 25 } }, problems: [] },
        ],
      },
    ]);
    const o = plans[0];
    expect(o.slots.shock).toEqual({ kind: 'match', fragmentId: 'copy-b', movedFrom: null, already: true });
    expect(o.slots.desire.kind).toBe('new');
    expect(o.slots.ideal).toEqual({ kind: 'empty', unequips: 'old-ideal' });
    expect(o.complete).toBe(true);
    const { added, assignments } = equipmentChanges(plans, new Set(['olga']));
    expect(added).toHaveLength(1);
    expect(assignments.olga).toMatchObject({ shock: 'copy-b', ideal: null, desire: added[0].id });
  });

  it('compares what the game shows with a target build, slot by slot', () => {
    const target = { shock: frag('t-shock', { substats: [{ stat: 'critDmg', value: 9.94 }, ...frag('x', {}).substats.slice(1)] }), ideal: frag('t-ideal', { slot: 'ideal', mainStat: { stat: 'critRate', value: 27 } }), desire: frag('t-desire', { slot: 'desire', mainStat: { stat: 'atkPct', value: 25 } }) };
    const read = {
      characterId: 'olga',
      filled: ['shock', 'ideal', 'imagination'] as SlotId[],
      pieces: [
        { slot: 'shock' as const, draft, problems: [] },
        { slot: 'ideal' as const, draft: { ...draft, slot: 'ideal' as const, mainStat: { stat: 'critDmg' as const, value: 40.8 } }, problems: [] },
        { slot: 'imagination' as const, draft: null, problems: ['bad read'] },
      ],
    };
    const r = compareWithTarget(gd, target, read);
    const by = Object.fromEntries(r.slots.map((s) => [s.slot, s.status]));
    expect(by).toEqual({ shock: 'match', suppression: 'match', denial: 'match', ideal: 'different', desire: 'empty', imagination: 'unreadable' });
    expect(r.done).toBe(false);
    expect(compareWithTarget(gd, { shock: target.shock }, { characterId: 'olga', filled: ['shock'], pieces: [{ slot: 'shock', draft, problems: [] }] }).done).toBe(true);
  });

  it('never gives one piece to two characters, and leaves unreadable slots alone', () => {
    const inventory = [frag('only', {})];
    const plans = planEquipment(gd, inventory, [
      { characterId: 'olga', filled: ['shock'], pieces: [{ slot: 'shock', draft, problems: [] }] },
      { characterId: 'rin', filled: ['shock', 'ideal'], pieces: [{ slot: 'shock', draft, problems: [] }, { slot: 'ideal', draft: null, problems: ['bad read'] }] },
    ]);
    expect(plans[0].slots.shock).toMatchObject({ kind: 'match', fragmentId: 'only' });
    expect(plans[1].slots.shock.kind).toBe('new');
    expect(plans[1].slots.ideal).toEqual({ kind: 'unreadable', problems: ['bad read'] });
    expect(plans[1].complete).toBe(false);
    expect(equipmentChanges(plans, new Set(['rin'])).assignments.rin).not.toHaveProperty('ideal');
  });
});
