import { create } from 'zustand';
import type { FragmentDraft } from '../domain/calc/rolls';
import type { GameData } from '../domain/gameData';
import {
  DETAILS,
  FRAGMENT_LIST,
  filledListCells,
  filterActive,
  filterPanelOpen,
  fragmentListRequest,
  matchSetName,
  readFilterSets,
  readSetCards,
  SET_FILTER,
  setCardClick,
  setDialogOpen,
  setDialogRequest,
  setFilterPanelRequest,
  setNamesRequest,
  fragmentListOrSwapRequest,
  readSwapConfirm,
  SWAP_CONFIRM,
  panelButton,
  readListPanel,
  detailsRequest,
  detailsView,
  filledSlots,
  nextPortraitClick,
  readSlotPanel,
  readStatsTab,
  REF_H,
  REF_W,
  selectedPortraitY,
  slotPanelRequest,
  AFFINITY,
  affinityHeartVisible,
  affinityOpen,
  affinityRequest,
  neverClickAt,
  readAffinity,
  readAffinityLevel,
  partnersRequest,
  egoRequest,
  readEgoLevel,
  readPartnersTab,
  type AffinityBonus,
} from '../domain/ocr/characterScreens';
import { rarityFromColor, type Point, type ScreenReadReply, type ScreenReadRequest } from '../domain/ocr/fragmentScreen';
import { navigate } from './navigate';
import { displayKey } from '../domain/io/importer';
import { windowShapeProblem } from '../domain/ocr/windowShape';
import { verifyAfterEquip } from '../domain/ocr/equipVerify';
import { SoftPauseBudget, describeDiffs, matchAfterPause, pickGameWindow, waitForGameInFront, waitForIdle } from './helperPause';
import { Pace, gapAfterRead, patienceUsed } from './pace';
import { SLOT_IDS, type SlotId } from '../domain/types';
import type { CznoApi, ScanWindow } from '../shared/czno-api';

/**
 * Equipment pass: walks through the characters' Details pages and reads what each one wears.
 *
 * Per character: Stats tab (only the name and level, to know whose pieces follow) → the Affinity
 * heart, read the bonus, close the window with its X → Memory Fragments tab → click each filled slot
 * circle, read the panel, go back → click the next portrait in the left column. The game keeps the
 * open tab when the character changes, so that is two tab clicks per character. It stops when the
 * next click shows a character already read (end of the list).
 *
 * The only things it ever clicks are the two tab names, the Affinity heart and that window's X, filled
 * slot circles, the page's back arrow and the next portrait, each only after reading the screen and
 * confirming the expected page is showing. Using the mouse or keyboard pauses it. Nothing changes in
 * the app until the player reviews the result and applies it.
 */

export interface WornPiece {
  slot: SlotId;
  draft: FragmentDraft | null;
  problems: string[];
  corrections: string[];
  snapshot?: string;
}

export interface CharacterRead {
  characterId: string;
  name: string;
  level: number | null;
  /** Affinity bonus: from the level on the Stats tab's heart and the game's table, or the Affinity window. */
  affinity?: AffinityBonus | null;
  /** The Affinity level on the heart, when read. */
  affinityLevel?: number | null;
  /** What the two reads of the heart number gave when they could not be used (diagnostics: 1 of 38 live characters, 2026-11-21). */
  affinityReads?: [string, string, string];
  /** The equipped partner from the Partners tab (2026-10-25): null = none equipped; undefined = not read. */
  partner?: { partnerId: string; level: number | null; promotion: number | null; ego: number | null } | null;
  /** Ego Manifestation level E0-E6 counted from the gold stars on the Ego Manifestation tab (2026-11-21); null = not readable. */
  ego?: number | null;
  /** Slots that showed a piece on the Memory Fragments tab. */
  filled: SlotId[];
  pieces: WornPiece[];
  problems: string[];
  at: string;
}

export type EquipScanStatus = 'idle' | 'waiting-window' | 'running' | 'paused' | 'finished';

/** A piece "Equip for me" should put on: the stats it is recognised by. */
/** `equippedBy`: who wears the piece in the app; needed to answer the game's swap confirmation. */
export type EquipTarget = Pick<FragmentDraft, 'slot' | 'setId' | 'rarity' | 'level' | 'mainStat' | 'substats'> & { equippedBy?: string | null };

export interface EquipForMeSlot {
  slot: SlotId;
  /** 'skipped': the build's piece is one Equip for me does not handle (explicitly excluded from this run); equip it by hand. */
  outcome: 'equipped' | 'already' | 'not-found' | 'stopped' | 'skipped';
  note?: string;
}

export interface EquipScanStore {
  status: EquipScanStatus;
  message: string;
  window: ScanWindow | null;
  characters: CharacterRead[];
  elevationBlocked: boolean;
  /** Picture of the screen when the pass stopped on an unexpected screen (memory only). */
  failShot: string | null;
  /** Result of the last single-character check (guided equipping); not kept across restarts. */
  checked: CharacterRead | null;
  /** What the last start was: the full pass, a check of one character, or Equip for me. */
  mode: 'pass' | 'check' | 'equip';
  /** Outcome per slot of the last "Equip for me" (memory only). */
  equipped: { characterId: string; slots: EquipForMeSlot[] } | null;
  /** Equips the target pieces in the game (the character's fragment list must be open, filtered by set). */
  equipForMe(gd: GameData, characterId: string, targets: Partial<Record<SlotId, EquipTarget>>, skipped?: { slot: SlotId; note: string }[]): Promise<void>;
  start(gd: GameData): Promise<void>;
  /** Reads only this character's worn pieces (its Details page must be open in game), then stops. */
  check(gd: GameData, characterId: string): Promise<void>;
  pause(reason?: string): void;
  clear(): void;
}

export interface EquipScanDeps {
  api: CznoApi['scan'] | null;
  sleep(ms: number): Promise<void>;
  now(): string;
  /** Writes a stop to the local error log (data folder/logs), with the picture of the screen. */
  log(entry: { kind: string; message: string; details?: string }, pngDataUrl: string | null): Promise<unknown>;
}

const defaultDeps: EquipScanDeps = {
  // Looked up when used: the Tauri bridge installs window.czno after this module loads.
  get api() {
    return typeof window !== 'undefined' ? (window.czno?.scan ?? null) : null;
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => new Date().toISOString(),
  log: (entry, png) => (typeof window !== 'undefined' && window.czno ? window.czno.app.log(entry, png) : Promise.resolve()),
};
let deps: EquipScanDeps = defaultDeps;
export function setEquipScanDeps(d: Partial<EquipScanDeps>): void {
  deps = Object.defineProperties(Object.create(defaultDeps) as EquipScanDeps, Object.getOwnPropertyDescriptors(d));
}

const STORAGE_KEY = 'czno.equipScan.v1';
const SETTLE_MS = 1200;
/** Short wait after a click so the game has started reacting; then the screen is read until it shows the result. */
const AFTER_CLICK_MS = 250;
/** Run 2: where the self-tuning wait after a click starts. Measured live: a base of 120 ms did not make the character pass faster (405 s vs 400 s at 1920, 369 s vs 349 s at 1280: the first reads were stale and cost a full read each), so it stays at the old 250 ms; the wait only grows when reads come early. */
const AFTER_CLICK_BASE_MS = 250;
const OWN_INPUT_SLACK_MS = 250;
/** How often the screen is read again while waiting for the game. */
const POLL_MS = 250;
/**
 * How long a click's result is waited for before the scan stops: some characters (Cassius) take
 * several seconds to switch in. Fast screens are acted on as soon as they are read.
 */
const PATIENCE_MS = 3500;
/** Clicks whose result may look the same as before (two identical pieces) are waited for only this long. */
const SHORT_PATIENCE_MS = 1000;
/** How long the Affinity number may take to show the same value on two frames in a row before it counts as unreadable. */
const AFFINITY_SETTLE_MS = 2000;
/** A tab, back or heart click that changed nothing after this long was lost by the game: click once more. */
const RECLICK_AFTER_MS = 1500;
/** How long a set card may take to show its new state before the click is repeated (a click on a card toggles it, so repeating is a risk). */
const CARD_CLICK_PATIENCE_MS = 2500;
/**
 * Navigation clicks (tabs, back arrow, slot circles, next portrait) that change nothing are repeated every RETRY_EVERY_MS, up to
 * CLICK_ATTEMPTS times, before the pass stops (live test 2026-11-21: about 2% of clicks were lost to animations). Only these
 * navigation clicks repeat on their own; Equip, Confirm and every other click are never repeated by this.
 */
const RETRY_EVERY_MS = 900;
const CLICK_ATTEMPTS = 6;
/**
 * The slot circles fade in after the Memory Fragments tab appears (live test 2026-11-21: the first frame showed 1 of 6 filled slots
 * on Olga, 4 of 6 on Blazebell). The filled slots are read again until the answer has stayed the same for this many reads.
 */
const FILLED_STABLE_READS = 5;
const FILLED_PATIENCE_MS = 3500;
const MAX_CHARACTERS = 80;
/** Equip for me scrolls the fragment list by dragging from the 5th row to the 1st (four rows; the owner, 2026-10-18). */
const LIST_SCROLL = { from: FRAGMENT_LIST.cells[13], to: FRAGMENT_LIST.cells[1] };
/** Safety limit for list screens per slot (about 40 x 9 new pieces). */
const MAX_LIST_SCREENS = 40;

function load(): { characters?: CharacterRead[]; window?: ScanWindow | null } {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function persist(characters: CharacterRead[], window: ScanWindow | null): void {
  try {
    const slim = characters.map((c) => ({ ...c, pieces: c.pieces.map(({ snapshot: _s, ...p }) => p) }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ characters: slim, window }));
  } catch {
    /* progress just isn't kept across restarts */
  }
}

class Stop extends Error {
  constructor(
    readonly status: EquipScanStatus,
    message: string,
  ) {
    super(message);
  }
}

/**
 * What an Equip for me run has put on (the owner, 2026-11-20): kept for the same character and the same build, so pressing the
 * button again after a pause continues with the slots not done yet instead of opening every slot again. Dropped when
 * the build or the character differs, after 24 hours, or when the check afterwards finds a difference.
 */
const PROGRESS_KEY = 'czno.equipProgress.v1';
const PROGRESS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export interface EquipProgress {
  characterId: string;
  /** The build's pieces as the game shows them: slot and stats, so a changed build gives a different key. */
  key: string;
  slots: Partial<Record<SlotId, 'equipped' | 'already'>>;
  at: number;
}
export function equipTargetsKey(gd: GameData, targets: Partial<Record<SlotId, EquipTarget>>): string {
  return SLOT_IDS.flatMap((s) => (targets[s] ? [`${s}:${displayKey(gd, targets[s]!)}`] : [])).join('|');
}
export function loadEquipProgress(characterId: string, key: string, now = Date.now()): Partial<Record<SlotId, 'equipped' | 'already'>> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PROGRESS_KEY) : null;
    const p = raw ? (JSON.parse(raw) as EquipProgress) : null;
    return p && p.characterId === characterId && p.key === key && now - p.at < PROGRESS_MAX_AGE_MS ? p.slots : {};
  } catch {
    return {};
  }
}
export function saveEquipProgress(p: EquipProgress | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (p) localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
    else localStorage.removeItem(PROGRESS_KEY);
  } catch {
    /* progress just isn't kept */
  }
}

let generation = 0;
const saved = load();
/** Seconds into the last Equip for me run at which each step happened, written to the error log with it. */
let equipTrace: string[] = [];
/** The character of the Equip for me run in progress, for the error log when the run stops before the first slot (the log said "Character: ?", 2026-11-23). */
let equipCharacter: string | null = null;
let equipT0 = 0;
const mark = (step: string) => equipTrace.push(`${((Date.now() - equipT0) / 1000).toFixed(1)} s ${step}`);

export const useEquipScan = create<EquipScanStore>((set, get) => {
  const update = (patch: Partial<EquipScanStore>) => {
    set(patch);
    if ('characters' in patch || 'window' in patch) persist(get().characters, get().window);
  };

  /**
   * Reading and clicking for one run: every click first checks that the player has not used the
   * mouse or keyboard since the last click (then it pauses), and only goes to the game window when
   * it is in front. `hint` is added to the pause message (where to continue from).
   */
  const session = async (gen: number, hint: () => string) => {
    const api = deps.api!;
    const hwnd = get().window!.hwnd;
    let ownInput: number | null = null;
    {
      const inp = await api.input();
      if (inp.ok) ownInput = inp.result.lastInput;
    }
    const alive = () => {
      if (gen !== generation) throw new Stop('paused', '');
    };
    /** The last screen read and the request that made it: after a soft pause the screen must still match it. */
    let lastRead: { req: ScreenReadRequest; reply: ScreenReadReply } | null = null;
    const soft = new SoftPauseBudget();
    /**
     * The game lost focus (the owner, 2026-11-20): nothing is clicked while waiting up to 20 s for it to come back; then,
     * once the player has let go of the mouse and keyboard, the same request is read again and the run carries on
     * only if the screen shows exactly what it showed before. Anything else is a normal pause.
     */
    /** After a wait: once the player has let go of the mouse and keyboard, read the same request again and carry on only if nothing on screen changed. */
    const settleAfterPause = async (what: string) => {
      const idle = await waitForIdle(api, deps.sleep);
      if (idle === null) throw new Stop('paused', `The mouse or keyboard kept moving, so I waited and then stopped. Nothing was clicked.${hint()}`);
      ownInput = idle;
      const before = lastRead;
      const cmp = before ? await matchAfterPause(async () => { const r = await api.read({ ...before.req, hwnd }); return r.ok ? r.result : null; }, before.reply, deps.sleep) : null;
      if (!before || !cmp || !cmp.same) {
        mark(`soft pause: screen differs after "${what}"${describeDiffs(cmp?.diffs ?? [])}`);
        throw new Stop('paused', `${what}, but the screen is not what it was${describeDiffs(cmp?.diffs ?? [])}, so I stopped without clicking.${hint()}`);
      }
      set({ message: `${what} and the screen is unchanged. Carrying on…` });
    };
    const regainGame = async () => {
      if (!soft.take()) throw new Stop('paused', `The game lost focus again (more than ${soft.max} times in one run), so I stopped. Nothing was clicked.${hint()}`);
      set({ message: 'The game lost focus. Waiting up to 20 seconds for it to come back; nothing is clicked meanwhile…' });
      if (!(await waitForGameInFront(api, hwnd, deps.sleep))) throw new Stop('paused', `The game did not come back to the front within 20 seconds, so I stopped. Nothing was clicked.${hint()}`);
      await settleAfterPause('The game is back');
    };
    /** The player touched the mouse or keyboard (the owner, 2026-11-20): wait until they let go, check the screen, carry on (three times at most per run). */
    const softInput = async () => {
      if (!soft.take()) throw new Stop('paused', `You touched the mouse or keyboard more than ${soft.max} times in this run, so I stopped. Nothing was clicked.${hint()}`);
      set({ message: 'You touched the mouse or keyboard. Waiting until you let go, then I check the screen and carry on…' });
      await settleAfterPause('You let go');
    };
    const read = async (req: ScreenReadRequest): Promise<ScreenReadReply> => {
      alive();
      const res = await api.read({ ...req, hwnd });
      if (!res.ok) throw new Stop('paused', `Could not read the screen: ${res.error}`);
      const r = res.result;
      lastRead = { req, reply: r };
      // A slow read goes into the Equip for me log's steps: capture, text reading and the slowest region.
      if ((r.ms ?? 0) > 1500) mark(`slow read: ${r.ms} ms (capture ${r.captureMs ?? '?'} ms, cutting out ${r.cropMs ?? '?'} ms, text ${r.ocrMs ?? '?'} ms in ${req.regions.length} regions; slowest ${r.slowest ? `${r.slowest.key} [${r.slowest.mode}] ${r.slowest.ms} ms` : '?'})`);
      return r;
    };
    /** Run 2 (2026-11-22): the wait after a click starts at AFTER_CLICK_BASE_MS and learns from how often the first read was still the old screen. */
    const pace = new Pace(AFTER_CLICK_BASE_MS, AFTER_CLICK_MS * 2);
    const click = async (p: Point) => {
      alive();
      const never = neverClickAt(p);
      if (never) throw new Stop('paused', `Refused to click ${never}: a helper must never press it. Nothing was clicked.`);
      const inp = await api.input();
      if (!inp.ok) throw new Stop('paused', inp.error);
      if (ownInput !== null && inp.result.lastInput - ownInput > OWN_INPUT_SLACK_MS) await softInput();
      let res = await api.click(hwnd, REF_W, REF_H, p.x, p.y);
      if (res.ok && res.result.status === 'not-foreground') {
        await regainGame();
        res = await api.click(hwnd, REF_W, REF_H, p.x, p.y);
      }
      if (!res.ok) throw new Stop('paused', res.error);
      if (res.result.status === 'not-foreground') throw new Stop('paused', 'The game is not the window in front, so I stopped. Nothing was clicked.');
      if (res.result.status === 'blocked') {
        set({ elevationBlocked: true });
        throw new Stop('paused', 'Windows blocked the click. If the game runs as administrator, restart Ghostly’s CZN Optimizer as administrator.');
      }
      if (res.result.status !== 'ok') throw new Stop('paused', `The click was not sent (${res.result.status}).`);
      ownInput = res.result.lastInput;
      await deps.sleep(pace.wait());
    };
    /** Press-and-drag inside the game (scrolls the fragment list), with the same checks as a click. */
    const drag = async (from: Point, to: Point) => {
      alive();
      const inp = await api.input();
      if (!inp.ok) throw new Stop('paused', inp.error);
      if (ownInput !== null && inp.result.lastInput - ownInput > OWN_INPUT_SLACK_MS) await softInput();
      let res = await api.drag(hwnd, REF_W, REF_H, from.x, from.y, to.x, to.y);
      if (res.ok && res.result.status === 'not-foreground') {
        await regainGame();
        res = await api.drag(hwnd, REF_W, REF_H, from.x, from.y, to.x, to.y);
      }
      if (!res.ok) throw new Stop('paused', res.error);
      if (res.result.status === 'not-foreground') throw new Stop('paused', 'The game is not the window in front, so I stopped. Nothing was clicked.');
      if (res.result.status === 'blocked') {
        set({ elevationBlocked: true });
        throw new Stop('paused', 'Windows blocked the click. If the game runs as administrator, restart Ghostly’s CZN Optimizer as administrator.');
      }
      if (res.result.status !== 'ok') throw new Stop('paused', `The scroll was not sent (${res.result.status}).`);
      ownInput = res.result.lastInput;
      await deps.sleep(AFTER_CLICK_MS);
    };
    /** Keeps a picture of the whole screen, so the reason for a stop can be seen in the app. */
    const keepShot = async () => {
      const shot = await api.read({ refWidth: REF_W, refHeight: REF_H, regions: [], probes: [], snapshot: { left: 0, top: 0, width: REF_W, height: REF_H }, hwnd }).catch(() => null);
      set({ failShot: shot && shot.ok ? (shot.result.snapshot ?? null) : null });
    };
    /**
     * Reads until `ok` holds, so the next click goes out as soon as the game shows the result. Gives
     * up after `patience` ms and returns the last read; the caller decides whether that is a stop.
     */
    const readUntil = async (req: ScreenReadRequest, ok: (reply: ScreenReadReply) => boolean, patience = PATIENCE_MS) => {
      let reply = await read(req);
      // (`ok` can keep count of the reads it has seen, so it is called exactly once per read.)
      let good = ok(reply);
      if (good) pace.good();
      else pace.late();
      // The pause between attempts shrinks by the time a read itself takes; the patience is still the same real time.
      for (let waited = AFTER_CLICK_MS; !good && waited < patience; ) {
        const gap = gapAfterRead(POLL_MS, reply.ms);
        await deps.sleep(gap);
        reply = await read(req);
        good = ok(reply);
        waited += patienceUsed(POLL_MS, gap, reply.ms);
      }
      return reply;
    };
    return { read, click, drag, keepShot, readUntil };
  };

  /** What a fragment panel shows, to tell whether a click changed it. */
  const panelKey = (r: ScreenReadReply) => ['ptitle', 'plevel', 'pbutton', 'pvalue0', 'pvalue1', 'pvalue2', 'pvalue3', 'pvalue4'].map((k) => r.texts[k] ?? '').join('|');

  const run = async (gd: GameData, gen: number, only: string | null, resuming = false, slotFilter: SlotId[] | null = null) => {
    /** Name of the last character fully read, for the "where to resume" hint. */
    let lastRead: string | null = get().characters.at(-1)?.name ?? null;
    const resumeHint = () =>
      lastRead
        ? ` To continue: in the game, open the Stats tab of ${lastRead} (the last character read) or of the character to continue from, then press Resume.`
        : " To continue: in the game, open a character's Stats tab, then press Resume.";
    const { read, click, keepShot, readUntil } = await session(gen, () => resumeHint());
    /** Reads until the game shows `want` (and `also` holds), then returns at once; stops after the patience. */
    const expect = async (want: 'stats-tab' | 'partners-tab' | 'fragments-tab' | 'slot-panel', req = detailsRequest(), also: (r: ScreenReadReply) => boolean = () => true) => {
      const reply = await readUntil(req, (r) => detailsView(r) === want && also(r));
      const view = detailsView(reply);
      if (view !== want) {
        const names = { 'stats-tab': 'the Stats tab', 'partners-tab': 'the Partners tab', 'fragments-tab': 'the Memory Fragments tab', 'slot-panel': 'a fragment panel', other: 'an unexpected screen' };
        await keepShot();
        throw new Stop('paused', `Expected ${names[want]} but found ${names[view]}.${resumeHint()}`);
      }
      return reply;
    };
    /**
     * Clicks a tab or the back arrow and waits for `want`. When the game still shows the screen it
     * showed before (the click landed during an animation and was lost), it clicks once more.
     */
    const clickTo = async (p: Point, want: 'stats-tab' | 'partners-tab' | 'fragments-tab', _from: ReturnType<typeof detailsView>) => {
      for (let attempt = 1; attempt <= CLICK_ATTEMPTS; attempt++) {
        await click(p);
        const r = await readUntil(detailsRequest(), (x) => detailsView(x) === want, RETRY_EVERY_MS);
        if (detailsView(r) === want) return r;
      }
      return expect(want);
    };
    /** The filled slots, once the circles have finished fading in (the same answer on FILLED_STABLE_READS reads in a row). */
    const settledFilled = async (first: ScreenReadReply): Promise<SlotId[]> => {
      let filled = filledSlots(first);
      let same = 1;
      // All six filled cannot grow any further: no need to wait.
      for (let waited = 0; filled.length < 6 && same < FILLED_STABLE_READS && waited < FILLED_PATIENCE_MS; waited += POLL_MS) {
        await deps.sleep(POLL_MS);
        const r = await read(detailsRequest());
        if (detailsView(r) !== 'fragments-tab') continue;
        const f = filledSlots(r);
        same = f.length === filled.length && f.every((x) => filled.includes(x)) ? same + 1 : 1;
        filled = f;
      }
      return filled;
    };
    /** Only Legendary pieces are taken from the Checker; lower ones are listed for entering by hand. */
    const legendaryOnly = (slot: SlotId, panel: ScreenReadReply, res: { draft: FragmentDraft | null; problems: string[]; corrections: string[] }) => {
      // The rarity label's colour decides, also when the rest of the panel did not read cleanly.
      const rarity = res.draft?.rarity ?? rarityFromColor(gd, panel.colors.prarity ?? [0, 0, 0]);
      return rarity && rarity !== 'legendary'
        ? { draft: null, problems: [`${gd.rarityById[rarity]?.name ?? 'Non-Legendary'} piece in ${gd.slotById[slot].name}: skipped, only Legendary pieces are read. Add it by hand.`], corrections: [], skipped: true }
        : { ...res, skipped: false };
    };

    // Get to a Details page.
    let reply = await read(detailsRequest());
    let view = detailsView(reply);
    if (only && view === 'slot-panel') {
      // Checking from the fragment list: read every slot right here. Leaving this screen would reset
      // the game's fragment filter. A filled slot shows its worn piece with "Remove"; an empty one only
      // suggests a piece ("Equip") or shows nothing.
      const name = gd.characterById[only]?.name ?? only;
      const filled: SlotId[] = [];
      const pieces: WornPiece[] = [];
      let before = panelKey(reply);
      for (const slot of SLOT_IDS) {
        // The check after Equip for me reads only the slots it changed (the owner, 2026-11-20).
        if (slotFilter && !slotFilter.includes(slot)) continue;
        set({ message: `Reading ${gd.slotById[slot].name}…` });
        await click(DETAILS.circles[slot]);
        // Two slots can look alike (both empty), so a panel that did not change is accepted after a short
        // wait; a blank in-between frame is not the list, so that is waited out.
        const isList = (x: ScreenReadReply) => detailsView(x) === 'slot-panel';
        let r = await readUntil(fragmentListRequest(), (x) => isList(x) && panelKey(x) !== before, SHORT_PATIENCE_MS);
        if (!isList(r)) r = await readUntil(fragmentListRequest(), isList);
        before = panelKey(r);
        if (detailsView(r) !== 'slot-panel') throw new Stop('paused', `The fragment list closed while reading.${resumeHint()}`);
        if (filterPanelOpen(r)) throw new Stop('paused', 'The filter panel is open. Press ESC in the game to close it, then press Check again.');
        if (panelButton(r) !== 'remove') continue;
        filled.push(slot);
        const raw = readListPanel(gd, r, slot);
        const res = legendaryOnly(slot, r, { ...raw, draft: raw.ok ? raw.draft : null });
        pieces.push({ slot, draft: res.draft, problems: res.problems, corrections: res.corrections });
      }
      set({ checked: { characterId: only, name, level: null, filled, pieces, problems: [], at: deps.now() } });
      throw new Stop('finished', `Checked the ${filled.length} worn piece${filled.length === 1 ? '' : 's'} on the open fragment list (the game's filter is kept). This screen does not show the character's name, so make sure it is ${name}'s list.`);
    }
    if (view === 'slot-panel') {
      await click(DETAILS.backArrow);
      reply = await readUntil(detailsRequest(), (r) => detailsView(r) !== 'slot-panel');
      view = detailsView(reply);
    }
    if (view === 'other') {
      // Smarter start (2026-11-22): from a screen the route table knows, walk to the Combatant List (and, for the full pass, into the first character).
      update({ message: only ? 'No character page is open. Going to the Combatant List…' : 'No character page is open. Going to the first character…' });
      const nav = await navigate(only ? 'combatant-list' : 'details', { read, click, sleep: deps.sleep });
      if (nav.ok && !only) {
        reply = await readUntil(detailsRequest(), (r) => detailsView(r) !== 'other');
        view = detailsView(reply);
      }
    }
    if (view === 'other') throw new Stop('paused', only ? `In the game, open ${gd.characterById[only]?.name ?? only} (Combatants → ${gd.characterById[only]?.name ?? only}), then press Check again.` : 'In the game, open a character (Combatants → a character), then resume.');

    const seen = new Set(get().characters.map((c) => c.characterId));
    let previous: string | null = null;
    let portraitTries = 0;
    /**
     * Picking up a paused pass (the owner, 2026-11-20): characters already read are passed over (only the name on the Stats
     * tab is read) until the first one not read yet, instead of reading the open character again.
     */
    const skipAhead = resuming && !only && seen.size > 0;
    let readThisRun = 0;
    /** Characters met in this run (read or passed over): meeting one again means the list wrapped round. */
    const metThisRun = new Set<string>();
    for (let n = 0; n < MAX_CHARACTERS; n++) {
      // 1. Stats tab: who is this, and what does the game say their stats are?
      if (detailsView(reply) !== 'stats-tab') reply = await clickTo(DETAILS.tabs.stats, 'stats-tab', detailsView(reply));
      let st = readStatsTab(gd, reply);
      // Right after a character switch the name shows before its class icon does (live 2026-11-22, 1920x1080: the pass stopped at Fei every time). Read again for a
      // moment before giving up; an icon that stays unconfirmed is still a stop.
      if (!st.characterId && st.problems.some((p) => /could not be confirmed/.test(p))) {
        reply = await readUntil(detailsRequest(), (r) => readStatsTab(gd, r).characterId !== null, 2500);
        st = readStatsTab(gd, reply);
      }
      const selY = selectedPortraitY(reply);
      if (!st.characterId) throw new Stop('paused', st.problems.join(' '));
      // Check for me records whichever character is open (the owner, 2026-11-20: the name is read first and the data is
      // attributed to it afterwards); it only says so when that is not the character asked for.
      const wrongOne = only && st.characterId !== only ? st.characterId : null;
      if (st.characterId === previous) {
        // The same character again: either the portrait click was lost or this is the end of the list. Click again a few times first.
        if (portraitTries < CLICK_ATTEMPTS - 2 && selY !== null && nextPortraitClick(selY)) {
          portraitTries++;
          await click(nextPortraitClick(selY)!);
          reply = await readUntil(detailsRequest(), (r) => detailsView(r) !== 'other', RETRY_EVERY_MS);
          n--;
          continue;
        }
        throw new Stop('finished', `Finished: ${get().characters.length} characters read (end of the list).`);
      }
      portraitTries = 0;
      if (metThisRun.has(st.characterId) && previous !== null) throw new Stop('finished', `Finished: back at ${st.nameRead}, who was already read.`);
      metThisRun.add(st.characterId);
      previous = st.characterId;
      if (skipAhead && readThisRun === 0 && seen.has(st.characterId)) {
        set({ message: `${st.nameRead} was already read; moving on to the next character…` });
        if (selY === null) {
          await keepShot();
          throw new Stop('paused', `Could not find the selected portrait in the left column.${resumeHint()}`);
        }
        await click(nextPortraitClick(selY)!);
        reply = await readUntil(detailsRequest(), (r) => detailsView(r) !== 'other');
        if (detailsView(reply) === 'other') {
          await keepShot();
          throw new Stop('paused', `An unexpected screen appeared after choosing the next character.${resumeHint()}`);
        }
        continue;
      }
      readThisRun++;
      set({ message: `Reading ${st.nameRead}…` });

      // 1b. Affinity: the level is written on the heart (2026-10-25); the bonus comes from the game's table.
      //     Read in both modes, no click. Only when the number cannot be read does the full pass open the
      //     Affinity window as before (the heart pops in after the name: look again briefly first).
      let affinity: AffinityBonus | null = null;
      let affinityLevel = readAffinityLevel(reply);
      if (affinityLevel === null) {
        reply = await readUntil(detailsRequest(), (r) => detailsView(r) === 'stats-tab' && readAffinityLevel(r) !== null, SHORT_PATIENCE_MS);
        affinityLevel = readAffinityLevel(reply);
      }
      if (affinityLevel !== null) {
        // The same number must show on a second frame: right after a character switch the heart can be half drawn, and then both
        // reads agree on a clipped value ("2" for 21, real 1920x1080 test 2026-11-21). Unstable stays unknown (the window is opened).
        let seen = affinityLevel;
        let settled = false;
        for (let waited = 0; !settled && waited < AFFINITY_SETTLE_MS; waited += POLL_MS) {
          await deps.sleep(POLL_MS);
          const again = await read(detailsRequest());
          if (detailsView(again) !== 'stats-tab') continue;
          reply = again;
          const now = readAffinityLevel(again);
          if (now !== null && now === seen) settled = true;
          else seen = now ?? seen;
        }
        affinityLevel = settled ? seen : null;
      }
      const affinityReads: [string, string, string] | undefined = affinityLevel === null ? [reply.texts.heartNum ?? '', reply.texts.heartNum2 ?? '', reply.texts.heartNum3 ?? ''] : undefined;
      const table = gd.gameTables?.affinity[affinityLevel ?? -1];
      if (table) affinity = { atk: table[0], def: table[1], hp: table[2] };
      if (!affinity && !only && affinityHeartVisible(reply)) {
        await click(AFFINITY.heart);
        // The window's title shows before its bonus lines have faded in: wait for readable lines.
        const loaded = (r: ScreenReadReply) => affinityOpen(r) && readAffinity(r) !== null;
        let a = await readUntil(affinityRequest(), loaded, RECLICK_AFTER_MS);
        if (!affinityOpen(a)) {
          const now = await read(detailsRequest());
          if (detailsView(now) === 'stats-tab' && affinityHeartVisible(now)) await click(AFFINITY.heart);
          a = await readUntil(affinityRequest(), loaded);
        }
        if (affinityOpen(a)) {
          affinity = readAffinity(a);
          // The window ignores an X pressed while it is still opening (live 2026-11-22, 2491x1401): press it again, up to three more times, a second apart.
          for (let attempt = 0; attempt < 4; attempt++) {
            await click(AFFINITY.close);
            const closed = await readUntil(detailsRequest(), (r) => detailsView(r) === 'stats-tab', RETRY_EVERY_MS);
            if (detailsView(closed) === 'stats-tab') break;
          }
        }
        const back = await readUntil(detailsRequest(), (r) => detailsView(r) === 'stats-tab');
        if (detailsView(back) !== 'stats-tab') {
          await keepShot();
          throw new Stop('paused', `The Affinity window did not close as expected. In the game, press ESC to close it, then press Resume.${resumeHint()}`);
        }
      }

      // 1c. Partners tab: who is equipped (name, level, Promotion stars, passive Lv = Ego Manifestation + 1).
      reply = await clickTo(DETAILS.tabs.partners, 'partners-tab', 'stats-tab');
      let partner: CharacterRead['partner'];
      const pr = readPartnersTab(gd, await readUntil(partnersRequest(), (r) => readPartnersTab(gd, r).partnerId !== undefined && (readPartnersTab(gd, r).partnerId === null || readPartnersTab(gd, r).level !== null), SHORT_PATIENCE_MS));
      if (pr.partnerId === null) partner = null;
      else if (pr.partnerId) partner = { partnerId: pr.partnerId, level: pr.level, promotion: pr.promotion, ego: pr.ego };

      // 1d. Ego Manifestation tab: the Ego level is the number of gold stars (no text reading). Best effort: when the tab does
      //     not show, or a star is neither clearly gold nor grey, the level stays unknown and the pass carries on.
      let ego: number | null = null;
      for (let attempt = 1; attempt <= 2 && ego === null; attempt++) {
        await click(DETAILS.tabs.egoManifestation);
        let seenLevel: number | null = null;
        // Panels fade in: the same level must show on two reads in a row.
        for (let waited = 0, agree = 0; waited < RETRY_EVERY_MS + RECLICK_AFTER_MS && agree < 2; waited += POLL_MS) {
          const e = await read(egoRequest());
          const lv = readEgoLevel(e);
          agree = lv !== null && lv === seenLevel ? agree + 1 : lv !== null ? 1 : 0;
          seenLevel = lv;
          if (agree >= 2) ego = lv;
          else await deps.sleep(POLL_MS);
        }
      }

      // 2. Memory Fragments tab: which slots are filled?
      reply = await clickTo(DETAILS.tabs.memoryFragments, 'fragments-tab', ego === null ? 'partners-tab' : 'stats-tab');
      const filled = await settledFilled(reply);

      // 3. Each filled slot: the circles stay in place while a panel is open, so click from slot to
      //    slot and go back once at the end. If a click did not change the panel, try once more.
      const pieces: WornPiece[] = [];
      let lastPanel: string | null = null;
      // A panel still showing the previous slot's piece has not switched yet: keep reading.
      const unchanged = (r: ScreenReadReply) => detailsView(r) === 'slot-panel' && lastPanel !== null && panelKey(r) === lastPanel;
      // The first panel has nothing to compare with, and its header shows before the piece has faded
      // in (a fast reader caught it half drawn): wait until it reads as a whole piece, or, for a piece
      // that cannot be read, until three reads in a row agree.
      let firstPanel: string | null = null;
      let sameReads = 0;
      const settled = (r: ScreenReadReply, slot: SlotId) => {
        const key = panelKey(r);
        sameReads = key === firstPanel ? sameReads + 1 : 1;
        firstPanel = key;
        return readSlotPanel(gd, r, slot).ok || sameReads >= 3;
      };
      for (const slot of filled) {
        const ready = (r: ScreenReadReply) => detailsView(r) === 'slot-panel' && (lastPanel === null ? settled(r, slot) : panelKey(r) !== lastPanel);
        await click(DETAILS.circles[slot]);
        firstPanel = null;
        let panel = await readUntil(slotPanelRequest(true), ready);
        for (let attempt = 2; unchanged(panel) && attempt <= CLICK_ATTEMPTS; attempt++) {
          await click(DETAILS.circles[slot]);
          panel = await readUntil(slotPanelRequest(true), ready, attempt === 2 ? SHORT_PATIENCE_MS : RETRY_EVERY_MS);
        }
        if (unchanged(panel)) throw new Stop('paused', `Clicking the ${gd.slotById[slot].name} slot did not change the panel.${resumeHint()}`);
        if (detailsView(panel) !== 'slot-panel') panel = await expect('slot-panel', slotPanelRequest(true));
        let raw = readSlotPanel(gd, panel, slot);
        let res = legendaryOnly(slot, panel, raw);
        // Run 2 (2026-11-22): a panel that was accepted because it differed from the last one can still be half drawn or mis-read (live, 1600x900:
        // "He th +2"). It is read up to twice more before it counts as a problem; the first read that parses wins, and one that never parses stays a problem.
        for (let retry = 0; !raw.ok && !res.skipped && retry < 2; retry++) {
          await deps.sleep(POLL_MS);
          const again = await read(slotPanelRequest(true));
          if (detailsView(again) !== 'slot-panel') break;
          panel = again;
          raw = readSlotPanel(gd, panel, slot);
          res = legendaryOnly(slot, panel, raw);
          if (raw.ok) mark(`${slot}: panel read again, now readable (retry ${retry + 1})`);
        }
        lastPanel = panelKey(panel);
        pieces.push({ slot, draft: res.draft, problems: res.problems, corrections: res.corrections, snapshot: raw.ok || res.skipped ? undefined : panel.snapshot });
      }
      if (filled.length) {
        for (let attempt = 1; attempt <= CLICK_ATTEMPTS; attempt++) {
          await click(DETAILS.backArrow);
          const r = await readUntil(detailsRequest(), (x) => detailsView(x) === 'fragments-tab', RETRY_EVERY_MS);
          if (detailsView(r) === 'fragments-tab') break;
        }
        await expect('fragments-tab');
      }

      const record: CharacterRead = {
        characterId: st.characterId,
        name: st.nameRead,
        level: st.level,
        affinity,
        affinityLevel,
        ...(affinityReads ? { affinityReads } : {}),
        partner,
        ego,
        filled,
        pieces,
        problems: st.problems,
        at: deps.now(),
      };
      if (only && wrongOne) {
        // Not the character asked for: keep what was read (it is real data for that character) and say so.
        update({ characters: [...get().characters.filter((c) => c.characterId !== st.characterId), record] });
        throw new Stop('paused', `The game shows ${st.nameRead}, not ${gd.characterById[only]?.name ?? only}, so I read ${st.nameRead} (saved with the other characters read). In the game, open ${gd.characterById[only]?.name ?? only}, then press Check again.`);
      }
      if (only) {
        set({ checked: record });
        const extra = [affinityLevel ? `Affinity ${affinityLevel}` : null, ego !== null ? `Ego E${ego}` : null, partner === null ? 'no partner' : partner ? `partner ${gd.partnerById[partner.partnerId]?.name ?? partner.partnerId}${partner.level ? ` Lv ${partner.level}` : ''}` : null].filter(Boolean).join(', ');
        throw new Stop('finished', `Checked ${st.nameRead}'s ${filled.length} worn piece${filled.length === 1 ? '' : 's'}${extra ? ` (${extra})` : ''}.`);
      }
      const others = get().characters.filter((c) => c.characterId !== st.characterId);
      update({ characters: [...others, record] });
      seen.add(st.characterId);
      lastRead = st.nameRead;

      // 4. Next portrait.
      if (selY === null) {
        await keepShot();
        throw new Stop('paused', `Could not find the selected portrait in the left column.${resumeHint()}`);
      }
      await click(nextPortraitClick(selY)!);
      reply = await readUntil(detailsRequest(), (r) => detailsView(r) !== 'other');
      if (detailsView(reply) === 'other') {
        await keepShot();
        throw new Stop('paused', `An unexpected screen appeared after choosing the next character.${resumeHint()}`);
      }
    }
    throw new Stop('finished', `Stopped after ${MAX_CHARACTERS} characters (safety limit).`);
  };

  return {
    status: saved.characters?.length ? 'paused' : 'idle',
    message: saved.characters?.length ? `${saved.characters.length} characters read so far.` : '',
    window: saved.window ?? null,
    characters: saved.characters ?? [],
    elevationBlocked: false,
    failShot: null,
    checked: null,
    mode: 'pass',

    equipped: null,

    start(gd) {
      // A pass that was paused with characters read continues where it is; a finished one starts a new pass.
      const resuming = get().status === 'paused' && get().characters.length > 0;
      return launch('pass', (gen) => run(gd, gen, null, resuming));
    },

    check(gd, characterId) {
      set({ checked: null });
      return launch('check', (gen) => run(gd, gen, characterId));
    },

    equipForMe(gd, characterId, targets, skipped = []) {
      set({ equipped: null });
      equipCharacter = characterId;
      return launch('equip', (gen) => equipRun(gd, gen, characterId, targets, skipped));
    },

    pause(reason = 'Paused.') {
      if (get().status !== 'running' && get().status !== 'waiting-window') return;
      generation++;
      set({ status: 'paused', message: reason });
      void deps.api?.end().catch(() => undefined);
    },

    clear() {
      generation++;
      update({ status: 'idle', message: '', characters: [], window: null, elevationBlocked: false, failShot: null });
    },
  };

  /**
   * "Equip for me": from the character's Stats tab (name check) it opens Memory Fragments, clicks the first
   * slot and sets the game's filter to the build's sets (applySetFilter). For each slot with a target piece: click the slot
   * circle, then click the listed pieces one by one and read the panel; on the target piece press
   * Equip (only when the button reads "Equip", or "Change" when the slot holds another piece) and
   * check that it then reads "Remove". Anything else
   * stops the run. It never clicks Remove, Dismantle, Craft or Upgrade; of the dialogs only the filter's and the swap confirmation.
   */
  async function equipRun(gd: GameData, gen: number, characterId: string, targets: Partial<Record<SlotId, EquipTarget>>, skipped: { slot: SlotId; note: string }[] = []): Promise<void> {
    const name = gd.characterById[characterId]?.name ?? characterId;
    const again = ` Then press Equip for me again; slots already done are skipped.`;
    equipTrace = [];
    equipT0 = Date.now();
    const { read, click, drag, keepShot, readUntil } = await session(gen, () => again);
    const slots: EquipForMeSlot[] = [];
    const targetKey = equipTargetsKey(gd, targets);
    /** Slots a pause or earlier press already finished for this build (only when nothing about the build changed). */
    const prior = loadEquipProgress(characterId, targetKey);
    const priorSlots = SLOT_IDS.filter((s) => prior[s] && targets[s]);
    /** Starts the status and the log when earlier progress is used. */
    const continuing = priorSlots.length ? `Continuing: ${priorSlots.map((s) => `${gd.slotById[s].numeral} ${gd.slotById[s].name}`).join(', ')} ${priorSlots.length === 1 ? 'was' : 'were'} done earlier. ` : '';
    if (continuing) mark(continuing.trim());
    const record = () => {
      set({ equipped: { characterId, slots: [...slots] } });
      const done = Object.fromEntries(slots.filter((x) => x.outcome === 'equipped' || x.outcome === 'already').map((x) => [x.slot, x.outcome]));
      saveEquipProgress(Object.keys(done).length ? { characterId, key: targetKey, slots: done, at: Date.now() } : null);
    };
    /** The panel last read, so a click's result is acted on as soon as the panel has changed. */
    let shown: string | null = null;
    const onList = async () => {
      // The list must show again (a click on an empty slot passes through a blank frame, which is not
      // the list yet) and the panel must have changed; two pieces can look exactly alike, so an
      // unchanged list is accepted after a short wait.
      const isList = (r: ScreenReadReply) => detailsView(r) === 'slot-panel';
      let reply = await readUntil(fragmentListRequest(), (r) => isList(r) && (shown === null || panelKey(r) !== shown), SHORT_PATIENCE_MS);
      if (!isList(reply)) reply = await readUntil(fragmentListRequest(), isList);
      shown = panelKey(reply);
      if (detailsView(reply) !== 'slot-panel') {
        await keepShot();
        throw new Stop('paused', `The Memory Fragments list is not showing. In the game, open ${name} → Memory Fragments and click any slot.${again}`);
      }
      if (filterPanelOpen(reply)) throw new Stop('paused', `The filter panel is open. Press ESC in the game to close it.${again}`);
      return reply;
    };
    const same = (d: FragmentDraft | null, t: EquipTarget) => !!d && displayKey(gd, d) === displayKey(gd, t);
    /**
     * The list's pieces animate in (after a slot click or a scroll): count them only once two reads
     * agree, otherwise a half-drawn list looks empty and the piece is reported "not found" untried.
     */
    const settleList = async (start: ScreenReadReply) => {
      let list = start;
      let reads = 0;
      for (let waited = 0, prev = filledListCells(list); waited < PATIENCE_MS; waited += POLL_MS) {
        await deps.sleep(POLL_MS);
        const again = await read(fragmentListRequest());
        reads++;
        if (detailsView(again) !== 'slot-panel') continue;
        const c = filledListCells(again);
        list = again;
        if (c === prev && c > 0) break;
        prev = c;
      }
      mark(`list settled: ${filledListCells(list)} pieces after ${reads} reads`);
      shown = panelKey(list);
      return list;
    };
    const setNames = (ids: string[]) => ids.map((id) => gd.setById[id]?.name ?? id).join(', ');
    /** Clicks `p` and reads until `ok`; a click lost during an animation is sent once more. */
    const clickFor = async (p: Point, req: ScreenReadRequest, ok: (r: ScreenReadReply) => boolean) => {
      await click(p);
      let r = await readUntil(req, ok, RECLICK_AFTER_MS);
      if (!ok(r)) {
        await click(p);
        r = await readUntil(req, ok);
      }
      return r;
    };
    /**
     * Clicks a Select set card (a click TOGGLES it). It is repeated only when, after a long wait, the card still shows its old state (a lost click);
     * a card that already shows the wanted state is never clicked again, whatever the footer text says.
     */
    const clickCard = async (p: Point, done: (r: ScreenReadReply) => boolean, stillOld: (r: ScreenReadReply) => boolean, id: string) => {
      await click(p);
      let r = await readUntil(setDialogRequest(), done, CARD_CLICK_PATIENCE_MS);
      if (!done(r) && stillOld(r)) {
        mark(`${id}: card still shows its old state after ${CARD_CLICK_PATIENCE_MS} ms; clicked once more`);
        await click(p);
        r = await readUntil(setDialogRequest(), done);
      }
      return r;
    };
    /**
     * Sets the game's fragment filter to the build's sets (the owner, 2026-10-25): leaving the Memory Fragments tab
     * clears it, so it cannot be set before the run. Filter → Reset (no grade, attribute or lock filter can hide a
     * piece) → Set: Select → pick each set in the dialog, scrolling it → Apply → the panel must list exactly
     * these sets → close the panel. Stops, without equipping anything, when a step does not show as expected.
     */
    const applySetFilter = async (want: string[], openPanel: ScreenReadReply | null = null) => {
      const stopHere = async (why: string) => {
        await keepShot();
        throw new Stop('paused', `${why} Nothing was equipped.${again}`);
      };
      set({ message: `Setting the game's filter to ${setNames(want)}…` });
      mark('opening the filter');
      let panel = openPanel && filterPanelOpen(openPanel) ? openPanel : await clickFor(SET_FILTER.filterButton, setFilterPanelRequest(), filterPanelOpen);
      if (!filterPanelOpen(panel)) await stopHere('The filter panel did not open.');
      panel = await clickFor(SET_FILTER.panelReset, setFilterPanelRequest(), (r) => filterPanelOpen(r) && readFilterSets(gd, r).length === 0);
      if (!filterPanelOpen(panel) || readFilterSets(gd, panel).length) await stopHere('The filter did not reset.');
      let dialog = await clickFor(SET_FILTER.setSelect, setDialogRequest(), setDialogOpen);
      if (!setDialogOpen(dialog)) await stopHere('The Select set list did not open.');
      mark('Select set open');
      const todo = new Set(want);
      let lastNames = '';
      for (let screen = 0; screen < 12 && todo.size; screen++) {
        // The cards may still be sliding after a scroll: read until two reads place them alike.
        let cards = readSetCards(dialog);
        for (let waited = 0; waited < PATIENCE_MS; waited += POLL_MS) {
          await deps.sleep(POLL_MS);
          dialog = await read(setDialogRequest());
          const now = readSetCards(dialog);
          const same = now.length > 0 && JSON.stringify(now) === JSON.stringify(cards);
          cards = now;
          if (same) break;
        }
        const names = await read(setNamesRequest(cards));
        const ids = cards.map((_, i) => matchSetName(gd, names.texts[`setname${i}`] ?? ''));
        const key = ids.join(',');
        if (key === lastNames) break; // the list no longer moves: its end
        lastNames = key;
        for (let i = 0; i < cards.length; i++) {
          const id = ids[i];
          // A card is clicked only when its state is wrong: a build set not picked, or another set picked (the
          // Reset should have cleared it). Judged against all the build's sets, not the ones still to pick: a set
          // picked on the previous screen shows again in the row kept by the scroll (Selena, 2026-10-25).
          if (!id) continue;
          const pick = want.includes(id);
          if (cards[i].picked === pick) {
            todo.delete(id);
            continue;
          }
          // Run 3 (2026-11-22, the owner's Mika run: "Healer's Journey did not show as picked", the card left grey with an orange outline): a card click
          // TOGGLES the pick, so it is never sent twice just because the footer text had not caught up. The card's own state is the evidence; the same
          // click is repeated only when, after a long wait, the card still shows its old state (a lost click).
          const cardNow = (r: ScreenReadReply) => readSetCards(r).find((x) => x.column === cards[i].column && Math.abs(x.top - cards[i].top) < 20);
          const isDone = (r: ScreenReadReply) => cardNow(r)?.picked === pick;
          dialog = await clickCard(setCardClick(cards[i]), isDone, (r) => cardNow(r)?.picked === !pick, id);
          if (!isDone(dialog)) await stopHere(`${gd.setById[id]?.name ?? id} did not show as ${pick ? 'picked' : 'cleared'} in the Select set list.`);
          if (pick && matchSetName(gd, dialog.texts.setDesc ?? '') !== id) mark(`${id}: picked, the footer text shows "${(dialog.texts.setDesc ?? '').slice(0, 30)}"`);
          todo.delete(id);
        }
        if (!todo.size) break;
        await drag(SET_FILTER.scroll.from, SET_FILTER.scroll.to);
        dialog = await read(setDialogRequest());
      }
      if (todo.size) {
        await click(SET_FILTER.cancel);
        await stopHere(`The game's Select set list has no ${setNames([...todo])} (you may own none of its pieces).`);
      }
      mark('sets picked');
      panel = await clickFor(SET_FILTER.apply, setFilterPanelRequest(), (r) => filterPanelOpen(r) && readFilterSets(gd, r).length > 0);
      const got = readFilterSets(gd, panel);
      if (got.length !== want.length || !want.every((id) => got.includes(id))) await stopHere(`The filter lists ${got.length ? setNames(got) : 'no set'} instead of ${setNames(want)}.`);
      const list = await clickFor(SET_FILTER.panelClose, fragmentListRequest(), (r) => !filterPanelOpen(r) && detailsView(r) === 'slot-panel');
      if (filterPanelOpen(list) || !filterActive(list)) await stopHere('The filter panel did not close with the filter on.');
      shown = null;
      mark('filter set');
    };
    /**
     * Before rebuilding the filter (the owner, 2026-11-20): open the Filter panel and read the sets it lists. When they already
     * are the build's sets and the filter is on, close the panel and keep it; otherwise the open panel goes on to
     * applySetFilter. The panel does not show a grade, attribute or lock filter, so a kept filter is trusted only until a
     * piece is not found: then the full routine (with its Reset) runs and the slot is looked at once more.
     */
    const reuseFilter = async (want: string[]): Promise<{ kept: true } | { kept: false; panel: ScreenReadReply | null }> => {
      mark('looking at the current filter');
      const panel = await clickFor(SET_FILTER.filterButton, setFilterPanelRequest(), filterPanelOpen);
      if (!filterPanelOpen(panel)) return { kept: false, panel: null };
      const got = readFilterSets(gd, panel);
      if (got.length !== want.length || !want.every((id) => got.includes(id))) return { kept: false, panel };
      const list = await clickFor(SET_FILTER.panelClose, fragmentListRequest(), (r) => !filterPanelOpen(r) && detailsView(r) === 'slot-panel');
      if (filterPanelOpen(list) || !filterActive(list)) return { kept: false, panel: null };
      return { kept: true };
    };
    const buildSets = [...new Set(SLOT_IDS.flatMap((s) => (targets[s] ? [targets[s]!.setId] : [])))];
    let filterSet = false;
    /** True while the game's filter was kept as found rather than built by this run. */
    let filterShortcut = false;
    let allowFilterShortcut = true;

    // Start on the character's Stats tab: the name is read there, so pieces never go on the wrong
    // character (the owner, 2026-10-23). Then Memory Fragments; each slot circle opens its fragment list.
    let start = await read(detailsRequest());
    let view = detailsView(start);
    if (view === 'other') {
      throw new Stop('paused', `In the game, open ${name} (Combatants → ${name}) on any of its Details tabs, then press Equip for me again. The app checks the character's name before equipping anything. Nothing was clicked.`);
    }
    if (view !== 'stats-tab') {
      // Starting from wherever the game is (the owner, 2026-11-20): only navigation is clicked (the fragment list's back arrow
      // and the Stats tab) until the name has been read; nothing that changes equipment is clicked before that.
      set({ message: `The game shows another part of the character page. Going to the Stats tab to check the name before equipping anything…` });
      if (view === 'slot-panel') {
        await click(DETAILS.backArrow);
        start = await readUntil(detailsRequest(), (r) => detailsView(r) !== 'slot-panel', RECLICK_AFTER_MS);
        view = detailsView(start);
      }
      if (view !== 'stats-tab') {
        if (view === 'other') {
          await keepShot();
          throw new Stop('paused', `The game did not go back to the character page. In the game, open ${name} on any of its Details tabs, then press Equip for me again. Nothing was equipped.`);
        }
        await click(DETAILS.tabs.stats);
        start = await readUntil(detailsRequest(), (r) => detailsView(r) === 'stats-tab', RECLICK_AFTER_MS);
        if (detailsView(start) !== 'stats-tab') {
          await click(DETAILS.tabs.stats);
          start = await readUntil(detailsRequest(), (r) => detailsView(r) === 'stats-tab');
        }
      }
      if (detailsView(start) !== 'stats-tab') {
        await keepShot();
        throw new Stop('paused', `The Stats tab did not open. In the game, open ${name} and click Stats, then press Equip for me again. Nothing was equipped.`);
      }
    }
    const shownCharacter = readStatsTab(gd, start);
    if (shownCharacter.characterId !== characterId) {
      const who = shownCharacter.characterId ? gd.characterById[shownCharacter.characterId]?.name ?? shownCharacter.nameRead : shownCharacter.nameRead || 'another character';
      throw new Stop('paused', `The game shows ${who}, not ${name}. In the game, open ${name} and click Stats, then press Equip for me again. Nothing was clicked.`);
    }
    mark(`${name} confirmed`);
    set({ message: `${continuing}${name} confirmed in the game: opening Memory Fragments…` });
    await click(DETAILS.tabs.memoryFragments);
    let tab = await readUntil(detailsRequest(), (r) => detailsView(r) === 'fragments-tab', RECLICK_AFTER_MS);
    // A click during an animation can be lost: click once more.
    if (detailsView(tab) === 'stats-tab') {
      await click(DETAILS.tabs.memoryFragments);
      tab = await readUntil(detailsRequest(), (r) => detailsView(r) === 'fragments-tab');
    }
    if (detailsView(tab) !== 'fragments-tab') {
      await keepShot();
      throw new Stop('paused', `Memory Fragments did not open. In the game, open ${name} and click Stats, then press Equip for me again.`);
    }
    for (let slotIndex = 0; slotIndex < SLOT_IDS.length; slotIndex++) {
      const slot = SLOT_IDS[slotIndex];
      const target = targets[slot];
      if (!target) {
        const skip = skipped.find((x) => x.slot === slot);
        if (skip) {
          slots.push({ slot, outcome: 'skipped', note: skip.note });
          record();
        }
        continue;
      }
      const slotName = `${gd.slotById[slot].numeral} ${gd.slotById[slot].name}`;
      if (prior[slot]) {
        // Finished earlier for this same build: not opened again (the check afterwards confirms it).
        slots.push({ slot, outcome: prior[slot]!, note: 'done earlier; not opened again' });
        record();
        set({ message: `${slotName}: done earlier, moving on…` });
        continue;
      }
      set({ message: `${slotName}: looking for the ${gd.setById[target.setId]?.name ?? target.setId} piece…` });
      await click(DETAILS.circles[slot]);
      mark(`${slot}: slot clicked`);
      let list = await onList();
      mark(`${slot}: list shown`);
      list = await settleList(list);
      // The game's filter, once (it stays on from slot to slot); set again if the game dropped it.
      if (buildSets.length && (!filterSet || !filterActive(list))) {
        const reuse = allowFilterShortcut && filterActive(list) ? await reuseFilter(buildSets) : ({ kept: false, panel: null } as const);
        if (reuse.kept) {
          filterShortcut = true;
          mark('filter already right; kept');
          set({ message: `${slotName}: the game's filter already shows the build's sets; keeping it.` });
        } else {
          await applySetFilter(buildSets, reuse.panel);
          filterShortcut = false;
        }
        filterSet = true;
        list = await settleList(await read(fragmentListRequest()));
      }
      /** What each listed piece read as, for the error log when the target is not found. */
      const seen: string[] = [];
      let unreadable = 0;
      // A worn piece is shown first with "Remove".
      if (panelButton(list) === 'remove' && same(readListPanel(gd, list, slot).draft, target)) {
        slots.push({ slot, outcome: 'already' });
        record();
        continue;
      }
      let count = filledListCells(list);
      let done = false;
      // The list shows 15 pieces (3 x 5). When the target is not among them, the list is dragged up by
      // four rows (one row stays in view, so no piece is skipped) and the new screen is checked, until
      // the piece is found or the list no longer moves (its end).
      let screens = 1;
      // Run 2 (2026-11-22, measured live): a scroll moves the list by whole rows, normally four (cell 0 is then the old
      // cell 12), fewer at the end of the list. The pieces a scroll shows again are not read again: the panel keys of the
      // previous screen are kept, the real offset is found from cell 0 and confirmed by the last shared cell.
      let prevKeys: string[] | null = null;
      /** Hard stop (run 3, the owner: "looped itself again"): a screen of the list whose 15 pieces are exactly an earlier screen of this slot means the list is not moving on. */
      const seenScreens = new Map<string, number>();
      let atEnd = false;
      for (;;) {
      const keys: string[] = [];
      /** Cells below this index show pieces already read on the previous screen (confirmed by two reads). */
      let skipBelow = 0;
      /** Offset (in cells) of this screen against the previous one, once found. */
      let shift = 0;
      /** Cell 0 of this screen is a piece the previous screen already counted (it is read once to find the offset). */
      let repeated0 = false;
      const readCell = async (i: number) => {
        await click(FRAGMENT_LIST.cells[i]);
        let panel = await onList();
        let parsed = readListPanel(gd, panel, slot);
        // A selected card can still be animating. Retry reads only; never guess an identity.
        for (let retry = 0; !parsed.draft && retry < 2; retry++) {
          await deps.sleep(POLL_MS);
          panel = await onList();
          parsed = readListPanel(gd, panel, slot);
          if (parsed.draft) mark(`${slot}: candidate ${i + 1} recovered on retry ${retry + 1}`);
        }
        return { panel, parsed };
      };
      for (let i = 0; i < count && !done; i++) {
        if (i > 0 && i < skipBelow) {
          keys[i] = prevKeys![i + shift];
          continue;
        }
        const { panel, parsed } = await readCell(i);
        keys[i] = panelKey(panel);
        if (i === 0 && prevKeys !== null && keys[0].replace(/\|/g, '') !== '') {
          if (keys[0] === prevKeys[0]) {
            atEnd = true;
            break;
          }
          // The largest matching shift is the safe one: a smaller guess would treat unread cells as seen.
          const found = [12, 9, 6, 3].find((m) => m < prevKeys!.length && prevKeys![m] === keys[0]);
          if (found !== undefined) {
            repeated0 = true;
            const overlap = prevKeys.length - found;
            if (count <= overlap) {
              atEnd = true;
              break;
            }
            // Confirm with the last shared cell before trusting the rest of the overlap.
            const last = overlap - 1;
            if (last === 0) {
              shift = found;
              skipBelow = 1;
            } else {
              const check = await readCell(last);
              if (panelKey(check.panel) === prevKeys[found + last]) {
                shift = found;
                skipBelow = overlap;
                mark(`${slot}: screen ${screens + 1} shows ${overlap} piece${overlap === 1 ? '' : 's'} again (list moved ${found / 3} row${found === 3 ? '' : 's'}); not read again`);
              }
            }
          }
        }
        const draft = parsed.draft;
        if (!draft && i === 0 && repeated0) {
          // counted on the previous screen
        } else if (!draft) {
          unreadable++;
          const details = JSON.stringify({ target: displayKey(gd, target), screen: screens, candidate: i + 1, problems: parsed.problems, corrections: parsed.corrections, texts: panel.texts, rarity: panel.colors.prarity }).slice(0, 5000);
          seen.push(`unreadable after 3 reads: ${details}`);
          // Capture the failed candidate, not whichever card happens to be last in the slot.
          if (unreadable <= 3) {
            await keepShot();
            await deps.log({ kind: 'scan-equip', message: `${slotName}: candidate ${i + 1} unreadable after retries.`, details }, get().failShot).catch(() => undefined);
          }
        } else if (!(i === 0 && repeated0)) seen.push(displayKey(gd, draft));
        if (!same(draft, target)) continue;
        const button = panelButton(panel);
        if (button === 'remove') {
          slots.push({ slot, outcome: 'already' });
        } else if (button === 'equip' || button === 'change') {
          // "Change" when the slot already holds another piece: the same press swaps this one in.
          await click(FRAGMENT_LIST.equipButton);
          let after = await readUntil(fragmentListOrSwapRequest(), (r) => panelButton(r) === 'remove' || readSwapConfirm(gd, r) !== null);
          // A piece another character wears: the game asks "equipped by <name>, equip it instead?". Equip for
          // me always answers Confirm (the owner, 2026-10-23: the app's record of who wears what can differ from the
          // game, e.g. after an import); it notes whom the piece came from.
          const swap = readSwapConfirm(gd, after);
          let takenFrom: string | null = null;
          if (swap) {
            takenFrom = swap.owner ? gd.characterById[swap.owner]?.name ?? swap.owner : swap.raw || 'another character';
            set({ message: `${slotName}: taking the piece from ${takenFrom}…` });
            await click(SWAP_CONFIRM.confirm);
            after = await readUntil(fragmentListRequest(), (r) => panelButton(r) === 'remove');
          }
          shown = panelKey(after);
          if (panelButton(after) !== 'remove' || !same(readListPanel(gd, after, slot).draft, target)) {
            await keepShot();
            slots.push({ slot, outcome: 'stopped', note: 'The game did not show the piece as equipped after Equip (a confirmation may be open).' });
            record();
            throw new Stop('paused', `After pressing Equip for the ${slotName} piece, the game did not show it as equipped; a confirmation may be open. Finish that slot in the game yourself. Nothing else was clicked.`);
          }
          slots.push(takenFrom ? { slot, outcome: 'equipped', note: `Taken from ${takenFrom}.` } : { slot, outcome: 'equipped' });
        } else {
          slots.push({ slot, outcome: 'stopped', note: `The panel's button reads "${panel.texts.pbutton ?? ''}".` });
          record();
          throw new Stop('paused', `The ${slotName} piece was found, but the panel's button reads neither Equip nor Change, so it was not pressed.`);
        }
        done = true;
        record();
      }
      if (!done && !atEnd && keys.length === FRAGMENT_LIST.cells.length && keys.every((k) => k.replace(/|/g, '') !== '')) {
        const sig = keys.join('¦');
        const earlier = seenScreens.get(sig);
        if (earlier !== undefined) {
          await keepShot();
          slots.push({ slot, outcome: 'stopped', note: `The game's list showed screen ${earlier} again as screen ${screens}.` });
          record();
          throw new Stop('paused', `The game's list for the ${slotName} slot shows the same 15 pieces on screen ${screens} as on screen ${earlier}, so it is not moving on and I stopped instead of going round again. Nothing else was clicked.${again}`);
        }
        seenScreens.set(sig, screens);
      }
      if (done || atEnd || count < FRAGMENT_LIST.cells.length || screens >= MAX_LIST_SCREENS) break;
      set({ message: `${slotName}: scrolling the list (screen ${screens + 1})…` });
      prevKeys = keys;
      await drag(LIST_SCROLL.from, LIST_SCROLL.to);
      list = await settleList(await read(fragmentListRequest()));
      if (detailsView(list) !== 'slot-panel') break;
      count = filledListCells(list);
      screens++;
      }
      if (!done && filterShortcut) {
        // The filter was kept as found and may hide the piece (a grade, attribute or lock filter does not show in its
        // panel): build it fully, with its Reset, and look at this slot once more.
        filterShortcut = false;
        allowFilterShortcut = false;
        filterSet = false;
        slotIndex--;
        continue;
      }
      if (!done) {
        // A list with no pieces at all is a different answer from "not among the pieces checked" (live finding 2026-11-21: the game shows an empty list).
        if (!seen.length && count === 0) slots.push({ slot, outcome: 'not-found', note: `The game's list for this slot is empty: no ${setNames(buildSets)} piece for the ${slotName} slot is in your game inventory (or a grade, attribute or lock filter hides it).` });
        else slots.push({ slot, outcome: 'not-found', note: `Not among the ${seen.length} pieces checked (${screens} screen${screens === 1 ? '' : 's'} of the list, filtered to the build's sets).${unreadable ? ` ${unreadable} could not be read after retries; the target may be one of them. See the local error log.` : ''}` });
        record();
        // Into the error log with a picture, so a miss can be looked into afterwards.
        await keepShot();
        await deps
          .log({ kind: 'scan-equip', message: `Equip for me: ${slotName} piece not found (${count} pieces listed).`, details: [`Looking for: ${displayKey(gd, target)}`, ...seen.map((x, k) => `Piece ${k + 1}: ${x}`)].join('\n') }, get().failShot)
          .catch(() => undefined);
      }
    }
    const n = (o: EquipForMeSlot['outcome']) => slots.filter((s) => s.outcome === o).length;
    const summary = `${continuing}Equip for me finished: ${n('equipped')} equipped, ${n('already')} already worn${n('not-found') ? `, ${n('not-found')} not found` : ''}${n('skipped') ? `, ${n('skipped')} skipped (equip by hand)` : ''}.`;
    // Afterwards (the owner, 2026-11-20): read what the character wears now and compare it with the build, so a slot that
    // was passed over or changed meanwhile shows up. Read only; a failed check never changes the result above.
    let verdict = ' Press Check in game to confirm.';
    // Slots already read as the build's piece (button Remove, same stats) during this run need no second look; the check
    // afterwards covers the slots it changed and the ones passed over from earlier progress. A difference widens it.
    const changed = slots.filter((s) => s.outcome === 'equipped' || s.note?.startsWith('done earlier')).map((s) => s.slot);
    if (!changed.length && slots.some((s) => s.outcome === 'already')) {
      verdict = ' Every piece was already in place and read back as in the build during this run.';
      if (!n('not-found')) saveEquipProgress(null);
    } else if (changed.length) {
      set({ message: `${summary} Checking what ${name} wears now…` });
      const readBack = async (slotFilter: SlotId[] | null) => {
        try {
          await run(gd, gen, characterId, false, slotFilter);
        } catch (err) {
          if (!(err instanceof Stop)) verdict = ` I could not check afterwards (${err instanceof Error ? err.message : String(err)}). Press Check in game to confirm.`;
          else if (err.status === 'paused') verdict = ` I could not check afterwards: ${err.message}`;
        }
        const read = get().checked;
        return read && read.characterId === characterId ? read : null;
      };
      let checked = await readBack(changed);
      let check = checked ? verifyAfterEquip(gd, targets, checked, changed) : null;
      if (check && !check.ok) {
        // Something is not as expected: look at every slot, not only the ones changed.
        set({ message: `${summary} A slot is not as expected; looking at every slot…` });
        checked = await readBack(null);
        check = checked ? verifyAfterEquip(gd, targets, checked) : check;
      }
      if (checked && check) {
        if (!check.ok) {
          const off = check.off.map((x) => `${x.label} (${x.status})`);
          saveEquipProgress(null);
          verdict = ` Checked afterwards: ${off.join(', ')} ${off.length === 1 ? 'is' : 'are'} not as in the build. Press Equip for me again to fix ${off.length === 1 ? 'it' : 'them'}.`;
        } else {
          if (!n('not-found')) saveEquipProgress(null);
          verdict = ` Checked afterwards: every piece of the build is on ${name}.`;
        }
      }
    }
    throw new Stop('finished', `${summary}${verdict}`);
  }

  /** Picks the game window and runs the full pass (only = null) or a check of one character. */
  async function launch(mode: EquipScanStore['mode'], body: (gen: number) => Promise<void>): Promise<void> {
    const api = deps.api;
    if (!api) {
      set({ status: 'paused', mode, message: 'Reading the game screen needs the desktop app.' });
      return;
    }
    const gen = ++generation;
    set({ status: 'waiting-window', mode, message: 'Switch to the game now (Alt+Tab or its taskbar button) within a minute…', elevationBlocked: false, failShot: null });
    const finish = async (status: EquipScanStatus, message: string, logIt = false) => {
      if (gen === generation) generation++;
      set({ status, message });
      // A stop that kept a picture of the screen (or an unexpected error) goes to the error log, and so
      // does every Equip for me run, with each slot's outcome.
      const eq = get().equipped;
      if (mode === 'equip' && message) {
        const lines = (eq?.slots ?? []).map((x) => `${x.slot}: ${x.outcome}${x.note ? ` (${x.note})` : ''}`);
        await deps.log({ kind: 'scan-equip', message, details: [`Character: ${eq?.characterId ?? equipCharacter ?? '?'}`, ...lines, ...(equipTrace.length ? ['Steps:', ...equipTrace] : [])].join('\n') }, status === 'paused' ? get().failShot : null).catch(() => undefined);
      } else if (status === 'paused' && message && (logIt || get().failShot)) {
        const last = get().characters.at(-1);
        await deps
          .log({ kind: `scan-${mode}`, message, details: last ? `Last character read: ${last.name}` : undefined }, get().failShot)
          .catch(() => undefined);
      }
      await api.end().catch(() => undefined);
      await api.focusApp().catch(() => undefined);
    };
    try {
      const picked = await pickGameWindow(api);
      if (gen !== generation) return;
      if (!picked.ok) return finish('paused', picked.error);
      if (!picked.result) return finish('paused', 'No game window was chosen. Press Start, then switch to the game within a minute.');
      const win = picked.result;
      update({ window: win });
      // A window that is not 16:9 would put every click and read in the wrong place (the owner, 2026-11-20).
      const shape = windowShapeProblem(win.client);
      if (shape) return finish('paused', shape);
      const self = await api.selfElevated();
      if (!(self.ok && self.result === 'yes') && win.elevated !== 'no') {
        set({ elevationBlocked: true });
        return finish('paused', 'The game runs as administrator, so Windows blocks clicks from this app. Restart Ghostly’s CZN Optimizer as administrator.');
      }
      const begun = await api.begin(win.hwnd);
      if (!begun.ok) return finish('paused', begun.error);
      set({ status: 'running', message: 'Starting… keep your hands off the mouse and keyboard.' });
      await deps.sleep(SETTLE_MS);
      await body(gen);
    } catch (err) {
      if (err instanceof Stop) {
        if (err.message || gen === generation) await finish(err.status, err.message || get().message);
      } else await finish('paused', err instanceof Error ? err.message : String(err), true);
    }
  }
});
