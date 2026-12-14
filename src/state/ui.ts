import { create } from 'zustand';

export type PageId =
  | 'dashboard'
  | 'characters'
  | 'character'
  | 'inventory'
  | 'assessment'
  | 'relics'
  | 'partners'
  | 'optimizer'
  | 'account'
  | 'compare'
  | 'import'
  | 'scan'
  | 'data'
  | 'profiles'
  | 'settings';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  text: string;
  /** Toasts with the same key (or the same text) replace each other instead of piling up. */
  key?: string;
  /** A button on the toast (for example Undo after a delete). The toast stays a little longer. */
  action?: { label: string; run(): void };
}

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  /** Confirm button on the left, Cancel on the right (multi-step confirmations alternate). */
  swap?: boolean;
  /** The user must type exactly this before the confirm button works (e.g. "I accept"). */
  typeToConfirm?: string;
  /** Counts as Cancel after this many ms (e.g. "Keep this zoom?"). */
  timeoutMs?: number;
  resolve(ok: boolean): void;
}

export interface CompareTarget {
  characterId: string;
  /** 'current' | `loadout:<id>` | `result:<index>` */
  left: string;
  right: string;
}

interface UiStore {
  page: PageId;
  characterId: string | null;
  /** Snapshot of the displayed roster when a character was opened; never persisted to an account. */
  characterBrowseOrder: string[];
  compare: CompareTarget | null;
  toasts: Toast[];
  confirmReq: ConfirmRequest | null;
  /** Q13: a file dropped on the window away from the Import page; the Import page loads it once. */
  pendingDropFile: File | null;
  setPendingDropFile(f: File | null): void;
  /** The Adjust picture dialog (position and zoom) is open for this character; opened after a new picture is set and from the portrait menu. */
  adjustPictureFor: string | null;
  setAdjustPictureFor(id: string | null): void;
  /** 'Open in Teams' (the owner, 2026-11-27): the character the Teams page opens on (glowing in the roster, with its teams); read once when Teams opens. */
  teamsFocus: string | null;
  inventoryFocusId: string | null;
  /** A set and/or slot the Inventory page opens filtered to (one use: the Dashboard's set-by-slot table). */
  inventoryPreset: { sets?: string[]; slots?: string[] } | null;
  /** Set while the Characters page is open to pick a character for another page (e.g. the Optimizer). */
  pickFor: PageId | null;
  pickCharacterFor(page: PageId): void;
  go(page: PageId, opts?: { teamsFor?: string | null; characterId?: string | null; compare?: CompareTarget | null; focus?: string | null; browseOrder?: string[]; inventoryPreset?: { sets?: string[]; slots?: string[] } | null }): void;
  /** Pages visited before / after the current one (mouse Back / Forward buttons, Alt+Left / Alt+Right). */
  history: { back: Place[]; forward: Place[] };
  /** Where the page area should scroll after a page change (top for a new page, the saved spot on Back/Forward). */
  scrollTarget: { top: number; seq: number };
  back(): void;
  forward(): void;
  /** Sets the current character without a history step (Characters → List selection; Back returns to it). */
  selectCharacter(characterId: string): void;
  toast(text: string, kind?: Toast['kind'], key?: string, action?: Toast['action']): void;
  dismiss(id: number): void;
  confirm(req: Omit<ConfirmRequest, 'resolve'>): Promise<boolean>;
}

interface Place {
  page: PageId;
  characterId: string | null;
  /** How far the page was scrolled when it was left (restored by Back / Forward). */
  scroll?: number;
  characterBrowseOrder?: string[];
}

/** Scroll position of the page area right now (0 outside the app, e.g. in tests). */
const currentScroll = () => (typeof document !== 'undefined' ? (document.getElementById('main')?.scrollTop ?? 0) : 0);

const HISTORY_MAX = 50;

let toastSeq = 0;

export const useUi = create<UiStore>((set, get) => ({
  page: 'dashboard',
  characterId: null,
  characterBrowseOrder: [],
  compare: null,
  toasts: [],
  confirmReq: null,
  pendingDropFile: null,
  setPendingDropFile(f) { set({ pendingDropFile: f }); },
  adjustPictureFor: null,
  setAdjustPictureFor(id) { set({ adjustPictureFor: id }); },
  inventoryFocusId: null,
  teamsFocus: null,
  inventoryPreset: null,
  pickFor: null,
  history: { back: [], forward: [] },
  scrollTarget: { top: 0, seq: 0 },
  pickCharacterFor(page) {
    const { page: from, characterId } = get();
    set({ page: 'characters', characterBrowseOrder: [], pickFor: page, history: { back: [...get().history.back, { page: from, characterId, characterBrowseOrder: get().characterBrowseOrder }].slice(-HISTORY_MAX), forward: [] } });
  },
  go(page, opts = {}) {
    const { page: from, characterId: fromChar } = get();
    const characterId = opts.characterId !== undefined ? opts.characterId : fromChar;
    const moved = from !== page || fromChar !== characterId;
    set({
      pickFor: null,
      page,
      characterId,
      characterBrowseOrder: page === 'character' ? [...(opts.browseOrder ?? [])] : [],
      compare: opts.compare !== undefined ? opts.compare : get().compare,
      inventoryFocusId: opts.focus ?? null,
      teamsFocus: opts.teamsFor ?? null,
      inventoryPreset: opts.inventoryPreset ?? null,
      history: moved ? { back: [...get().history.back, { page: from, characterId: fromChar, characterBrowseOrder: get().characterBrowseOrder, scroll: currentScroll() }].slice(-HISTORY_MAX), forward: [] } : get().history,
      // A new page opens at the top.
      scrollTarget: moved ? { top: 0, seq: get().scrollTarget.seq + 1 } : get().scrollTarget,
    });
  },
  selectCharacter(characterId) {
    if (get().characterId !== characterId) set({ characterId });
  },
  back() {
    const { back, forward } = get().history;
    const to = back.at(-1);
    if (!to) return;
    const { page, characterId } = get();
    set({
      pickFor: null,
      page: to.page,
      characterId: to.characterId,
      characterBrowseOrder: to.characterBrowseOrder ?? [],
      inventoryFocusId: null,
      teamsFocus: null,
      inventoryPreset: null,
      history: { back: back.slice(0, -1), forward: [...forward, { page, characterId, characterBrowseOrder: get().characterBrowseOrder, scroll: currentScroll() }] },
      // Back returns to where the page was scrolled.
      scrollTarget: { top: to.scroll ?? 0, seq: get().scrollTarget.seq + 1 },
    });
  },
  forward() {
    const { back, forward } = get().history;
    const to = forward.at(-1);
    if (!to) return;
    const { page, characterId } = get();
    set({
      pickFor: null,
      page: to.page,
      characterId: to.characterId,
      characterBrowseOrder: to.characterBrowseOrder ?? [],
      inventoryFocusId: null,
      teamsFocus: null,
      inventoryPreset: null,
      history: { back: [...back, { page, characterId, characterBrowseOrder: get().characterBrowseOrder, scroll: currentScroll() }], forward: forward.slice(0, -1) },
      scrollTarget: { top: to.scroll ?? 0, seq: get().scrollTarget.seq + 1 },
    });
  },
  toast(text, kind = 'info', key, action) {
    const id = ++toastSeq;
    const k = key ?? text;
    set({ toasts: [...get().toasts.filter((t) => (t.key ?? t.text) !== k), { id, kind, text, key, ...(action ? { action } : {}) }].slice(-5) });
    setTimeout(() => get().dismiss(id), kind === 'error' || action ? 9000 : 4500);
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
  confirm(req) {
    return new Promise<boolean>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const mine: ConfirmRequest = {
        ...req,
        resolve: (ok) => {
          if (timer) clearTimeout(timer);
          if (get().confirmReq === mine) set({ confirmReq: null });
          resolve(ok);
        },
      };
      set({ confirmReq: mine });
      if (req.timeoutMs) timer = setTimeout(() => mine.resolve(false), req.timeoutMs);
    });
  },
}));
