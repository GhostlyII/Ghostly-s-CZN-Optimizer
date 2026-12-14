import { startupRead } from './startupRead';
import { create } from 'zustand';
import { buildGameData, BUNDLED_RAW, bundledGameData, type GameData } from '../domain/gameData';
import { markValueCheck } from '../domain/calc/rolls';
import { applyGameDataEdits, type GameDataEdits } from '../domain/gameData/edits';
import { applyShared, extractShared } from '../persistence/shared';
import { zGameDataOverride, type GameDataOverride } from '../domain/gameData/schema';
import { defaultCharacterState } from '../domain/calc/stats';
import { applyImport, newId, type ImportOptions, type ImportPlan, type ImportSummary } from '../domain/io/importer';
import { applySlots, unequipAll as unequipAllOp } from '../domain/inventory/ops';
import { generateFragments } from '../domain/inventory/sample';
import type { OptimizerConfig } from '../domain/optimizer/prepare';
import type { RosterRecommendation } from '../domain/optimizer/roster';
import type { BuildProfile, CharacterState, Fragment, Loadout, PartnerInstance, Settings, SlotId } from '../domain/types';
import { createDefaultAdapter, type BackupInfo, type StorageAdapter } from '../persistence/adapters';
import { fillWeightedBasis } from '../domain/calc/objectives';
import { APP_VERSION, emptyAccount, parseAccount, zAccount, type AccountDocument } from '../persistence/schema';
import type { AppInfo } from '../shared/czno-api';

/**
 * The non-fragment part of an undo step (the owner, 2026-11-20): a removed partner copy (with the characters that had it
 * equipped) or a deleted saved build. Priority order and settings are not part of undo.
 */
interface ExtraChange {
  partner?: { before: PartnerInstance | null; after: PartnerInstance | null; holders: string[] };
  loadout?: { before: Loadout | null; after: Loadout | null };
  /**
   * "Reset all builds" (Q5, the owner 2026-11-26): the partner fields of every character it changed (the equipped partner and the
   * manual partner stats) and every saved build it deleted. Undo puts both back; redo clears them again.
   */
  reset?: { characters: Record<string, { before: ResetPartnerFields; after: ResetPartnerFields }>; loadouts: Loadout[] };
}

type ResetPartnerFields = Pick<CharacterState, 'partnerInstanceId' | 'partner'>;

interface HistoryEntry {
  label: string;
  before: Map<string, Fragment | null>;
  after: Map<string, Fragment | null>;
  extra?: ExtraChange;
}

/** Puts one side (before or after) of an undo step's partner/saved-build change into the account. */
export function applyExtraChange(account: AccountDocument, extra: ExtraChange | undefined, side: 'before' | 'after'): AccountDocument {
  if (!extra) return account;
  let next = account;
  if (extra.partner) {
    const target = extra.partner[side];
    const id = (extra.partner.before ?? extra.partner.after)!.id;
    const others = next.partners.filter((p) => p.id !== id);
    if (!target) {
      // Removed again (redo): unequip it from whoever has it now.
      const characters = Object.fromEntries(Object.entries(next.characters).map(([cid, c]) => [cid, c.partnerInstanceId === id ? { ...c, partnerInstanceId: null } : c]));
      next = { ...next, partners: others, characters };
    } else {
      // Back again (undo): equip it again on its old holders, unless they have another partner since.
      const characters = { ...next.characters };
      for (const cid of extra.partner.holders) {
        const c = characters[cid];
        if (c && !c.partnerInstanceId) characters[cid] = { ...c, partnerInstanceId: id };
      }
      next = { ...next, partners: [...others, target], characters };
    }
  }
  if (extra.loadout) {
    const target = extra.loadout[side];
    const id = (extra.loadout.before ?? extra.loadout.after)!.id;
    const others = next.loadouts.filter((l) => l.id !== id);
    next = { ...next, loadouts: target ? [...others, target] : others };
  }
  if (extra.reset) {
    const characters = { ...next.characters };
    for (const [cid, change] of Object.entries(extra.reset.characters)) {
      const c = characters[cid];
      if (c) characters[cid] = { ...c, ...change[side] };
    }
    const ids = new Set(extra.reset.loadouts.map((l) => l.id));
    const loadouts = side === 'before' ? [...next.loadouts.filter((l) => !ids.has(l.id)), ...extra.reset.loadouts] : next.loadouts.filter((l) => !ids.has(l.id));
    next = { ...next, characters, loadouts };
  }
  return next;
}

export type SaveState = { state: 'idle' | 'pending' | 'saving' | 'saved' | 'error'; at: string | null; error: string | null };

export interface AppStore {
  gd: GameData;
  gdOverrideError: string | null;
  account: AccountDocument;
  adapter: StorageAdapter | null;
  status: 'loading' | 'ready' | 'load-error';
  loadError: string | null;
  startupError: string | null;
  recoveredFrom: string | null;
  migratedFrom: number | null;
  /** Saved choices that were moved to a replacement while loading (shown once, then saved). */
  loadNotices: string[];
  /** True after a failed load: nothing is written until the user restores a backup or starts fresh. */
  persistenceBlocked: boolean;
  save: SaveState;
  appInfo: AppInfo | null;
  portraits: Record<string, string>;
  past: HistoryEntry[];
  future: HistoryEntry[];

  init(adapter?: StorageAdapter): Promise<void>;
  flush(): Promise<void>;

  addFragments(frags: Fragment[], label?: string): void;
  updateFragment(id: string, patch: Partial<Fragment>): void;
  updateFragments(ids: string[], patch: Partial<Fragment> | ((f: Fragment) => Partial<Fragment>), label?: string): void;
  deleteFragments(ids: string[]): void;
  duplicateFragment(id: string): string | null;
  equip(characterId: string, fragmentId: string): void;
  unequip(fragmentIds: string[]): void;
  applySlots(characterId: string, slots: Partial<Record<SlotId, string | null>>, label?: string): void;
  /** Equipment read from the game: add new pieces and set several characters' slots, as one undo step (backup first). */
  applyEquipmentScan(
    added: Fragment[],
    assignments: Record<string, Partial<Record<SlotId, string | null>>>,
    levels?: Record<string, number>,
    affinity?: Record<string, { atk: number; def: number; hp: number }>,
    /** Partner read in game per character: null = none equipped (2026-10-25). */
    partners?: Record<string, { partnerId: string; level: number | null; promotion: number | null; ego: number | null } | null>,
    /** Ego Manifestation level read in game per character (E0-E6, counted from the gold stars; 2026-11-21). */
    egos?: Record<string, number>,
  ): Promise<void>;
  unequipAll(characterId: string): void;
  /** Optimize roster: set several characters' slots at once, as one undo step (backup first). */
  applyRosterPlan(assignments: Record<string, Partial<Record<SlotId, string | null>>>, recommendations?: Record<string, RosterRecommendation>): Promise<void>;
  undo(): void;
  redo(): void;
  loadSampleData(): number;
  removeSampleData(): number;

  updateCharacter(characterId: string, patch: Partial<CharacterState>): void;
  addPartner(partnerId: string, progress?: Partial<Pick<PartnerInstance, 'level' | 'ascend' | 'limitBreak' | 'locked' | 'notes' | 'gameUid'>>): string;
  updatePartner(id: string, patch: Partial<Omit<PartnerInstance, 'id' | 'createdAt'>>): void;
  deletePartner(id: string): void;
  /** Equip (or with null, unequip) a partner. moveFromOthers takes it off any other character first. */
  equipPartner(characterId: string, instanceId: string | null, moveFromOthers?: boolean): void;
  markRecentCharacter(characterId: string): void;
  saveLoadout(characterId: string, name: string, slots: Partial<Record<SlotId, string>>, origin: Loadout['origin'], notes?: string): string;
  updateLoadout(id: string, patch: Partial<Loadout>): void;
  deleteLoadout(id: string): void;
  duplicateLoadout(id: string): string | null;
  saveCustomProfile(profile: BuildProfile): void;
  deleteCustomProfile(id: string): void;
  setOptimizerConfig(characterId: string, cfg: OptimizerConfig): void;
  /** Removes a character's saved optimizer settings, so it follows the recommended defaults again. */
  clearOptimizerConfig(characterId: string): void;
  updateSettings(patch: Partial<Settings>): void;

  applyImportPlan(plan: ImportPlan, options: ImportOptions): Promise<ImportSummary>;
  createBackup(label: string): Promise<BackupInfo | null>;
  /** Unequips every fragment and partner of every character (backup first; the fragment part is one undo step). */
  clearAllBuilds(): Promise<{ fragments: number; partners: number; savedBuilds: number }>;
  listBackups(): Promise<BackupInfo[]>;
  restoreFromJson(json: string, label: string): Promise<{ ok: true } | { ok: false; error: string }>;
  startFresh(): Promise<{ ok: true } | { ok: false; error: string }>;
  setGameDataOverride(raw: unknown | null): { ok: true } | { ok: false; error: string };
  /** Sets (or with null removes) one game-data edit; the change applies everywhere at once. */
  setGameDataEdit(key: string, value: number | null): { ok: true } | { ok: false; error: string };
  /** Removes the given edits (all when no keys are given). */
  clearGameDataEdits(keys?: string[]): void;
  refreshPortraits(): Promise<void>;
  profilesFor(characterId: string): BuildProfile[];
}

const SAVE_DELAY_MS = 500;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let savePromise: Promise<void> | null = null;
/** The shared settings as last read or written (only changes are written). */
let lastShared: string | null = null;

/**
 * Puts the settings every profile shares into the loaded account (2026-10-24). The first time there is no
 * shared file: Main's values are taken (or this account's when Main has none) and written.
 */
async function withShared(adapter: StorageAdapter, account: AccountDocument): Promise<AccountDocument> {
  if (!adapter.loadShared) return account;
  try {
    const r = await adapter.loadShared();
    let shared: unknown = r.json ? JSON.parse(r.json) : null;
    if (!shared) {
      let main: AccountDocument | null = null;
      try {
        const parsed = r.main ? parseAccount(JSON.parse(r.main)) : null;
        main = parsed?.ok ? parsed.value.account : null;
      } catch {
        main = null;
      }
      shared = extractShared(main ?? account);
      const text = JSON.stringify(shared);
      await adapter.saveShared?.(text);
      lastShared = text;
    } else lastShared = JSON.stringify(shared);
    return applyShared(account, shared);
  } catch (error) {
    lastShared = null;
    throw new Error(`Shared settings could not be loaded or saved: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

/** After a failed load the unreadable document must survive whatever replaces it. */
async function keepUnreadable(adapter: StorageAdapter): Promise<{ ok: true } | { ok: false; error: string }> {
  const kept = await adapter.preserveUnreadable().catch((err: unknown) => ({ ok: false as const, error: (err as Error).message }));
  return kept.ok ? { ok: true } : { ok: false, error: `Could not keep a copy of the unreadable data file, so nothing was changed: ${kept.error}` };
}

/**
 * The newest backup that still loads (the backup list is newest first; at most 10 are tried). Used when the
 * saved account is valid JSON that fails the data check.
 */
export async function newestReadableBackup(adapter: StorageAdapter): Promise<{ json: string; info: BackupInfo; parsed: Extract<ReturnType<typeof parseAccount>, { ok: true }> } | null> {
  const list = await adapter.listBackups().catch(() => [] as BackupInfo[]);
  for (const info of list.slice(0, 10)) {
    const read = await adapter.readBackup(info.id).catch(() => null);
    if (!read || !read.ok) continue;
    try {
      const parsed = parseAccount(JSON.parse(read.json));
      if (parsed.ok) return { json: read.json, info, parsed };
    } catch {
      // Not JSON: try the next one.
    }
  }
  return null;
}

function buildGd(override: unknown, edits?: GameDataEdits): { gd: GameData; error: string | null } {
  const hasEdits = !!edits && Object.keys(edits).length > 0;
  if ((override === undefined || override === null) && !hasEdits) return { gd: bundledGameData(), error: null };
  const parsed = override === undefined || override === null ? null : zGameDataOverride.safeParse(override);
  const raw = applyGameDataEdits(BUNDLED_RAW, edits);
  if (parsed && !parsed.success) {
    const plain = buildGameData(raw).data;
    return { gd: plain ?? bundledGameData(), error: 'The saved game-data override is invalid and was ignored.' };
  }
  const { data, errors } = buildGameData(raw, parsed ? (parsed.data as GameDataOverride) : null);
  if (data) return { gd: data, error: null };
  // Something does not fit: try the edits alone, then the shipped data, and say what was ignored.
  const editsOnly = parsed ? buildGameData(raw).data : null;
  return { gd: editsOnly ?? bundledGameData(), error: `${parsed && editsOnly ? 'The saved game-data override' : 'Your game-data edits'} were ignored: ${errors.slice(0, 3).join('; ')}` };
}

export const useApp = create<AppStore>((set, get) => {
  const scheduleSave = () => {
    if (get().persistenceBlocked || !get().adapter) return;
    set({ save: { ...get().save, state: 'pending' } });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void doSave(), SAVE_DELAY_MS);
  };

  const doSave = async (): Promise<void> => {
    saveTimer = null;
    const { adapter, persistenceBlocked } = get();
    if (!adapter || persistenceBlocked) return;
    const run = async () => {
      const doc: AccountDocument = { ...get().account, savedAt: nowIso(), appVersion: APP_VERSION };
      // Safety net: never write a document that would fail to load next time.
      const check = zAccount.safeParse(doc);
      if (!check.success) {
        const issue = check.error.issues[0];
        set({ save: { state: 'error', at: get().save.at, error: `Not saved - invalid value at ${issue?.path.join('.')}: ${issue?.message}. Your last valid save is unchanged.` } });
        return;
      }
      set({ save: { ...get().save, state: 'saving' } });
      let accountSaved = false;
      try {
        const res = await adapter.save(JSON.stringify(doc));
        if (!res.ok) throw new Error(res.error);
        accountSaved = true;
        if (adapter.saveShared) {
          const shared = JSON.stringify(extractShared(doc));
          if (shared !== lastShared) {
            await adapter.saveShared(shared);
            lastShared = shared;
          }
        }
        set({ save: { state: 'saved', at: res.savedAt, error: null } });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        set({ save: { state: 'error', at: get().save.at, error: accountSaved
          ? `Account saved, but shared settings were not saved: ${detail}. Press Ctrl+S to retry.`
          : `${detail}. Press Ctrl+S to retry.` } });
      }
    };
    savePromise = (savePromise ?? Promise.resolve()).then(run, run);
    await savePromise;
  };

  const commit = (account: AccountDocument) => {
    set({ account });
    scheduleSave();
  };

  const mutateInventory = (label: string, fn: (inv: Fragment[]) => Fragment[], extra?: ExtraChange) => {
    const { account, past } = get();
    const prev = account.inventory;
    const next = fn(prev);
    if (next === prev) return;
    const prevMap = new Map(prev.map((f) => [f.id, f]));
    const nextMap = new Map(next.map((f) => [f.id, f]));
    const before = new Map<string, Fragment | null>();
    const after = new Map<string, Fragment | null>();
    for (const [id, f] of nextMap) {
      const p = prevMap.get(id);
      if (p !== f) {
        before.set(id, p ?? null);
        after.set(id, f);
      }
    }
    for (const [id, p] of prevMap) {
      if (!nextMap.has(id)) {
        before.set(id, p);
        after.set(id, null);
      }
    }
    if (before.size === 0) {
      // No fragment changed, but a non-fragment change (Reset all builds: partners and saved builds) still gets its own undo step.
      if (extra) set({ past: [...past, { label, before, after, extra }].slice(-100), future: [] });
      return;
    }
    set({ past: [...past, { label, before, after, ...(extra ? { extra } : {}) }].slice(-100), future: [] });
    commit({ ...account, inventory: next });
  };

  const applyMap = (inv: Fragment[], map: Map<string, Fragment | null>): Fragment[] => {
    const out: Fragment[] = [];
    const seen = new Set<string>();
    for (const f of inv) {
      if (map.has(f.id)) {
        const v = map.get(f.id);
        if (v) out.push(v);
        seen.add(f.id);
      } else out.push(f);
    }
    for (const [id, v] of map) if (!seen.has(id) && v) out.push(v);
    return out;
  };

  const charState = (characterId: string): CharacterState => get().account.characters[characterId] ?? defaultCharacterState(get().gd, characterId);

  return {
    gd: bundledGameData(),
    gdOverrideError: null,
    account: emptyAccount(),
    adapter: null,
    status: 'loading',
    loadError: null,
    startupError: null,
    recoveredFrom: null,
    migratedFrom: null,
    loadNotices: [],
    persistenceBlocked: false,
    save: { state: 'idle', at: null, error: null },
    appInfo: null,
    portraits: {},
    past: [],
    future: [],

    async init(adapterArg) {
      const adapter = adapterArg ?? createDefaultAdapter();
      lastShared = null;
      set({ adapter, status: 'loading', startupError: null, loadError: null, persistenceBlocked: true });
      try {
        if (typeof window !== 'undefined' && window.czno) {
          window.czno.app.info().then((appInfo) => set({ appInfo })).catch(() => undefined);
        }
        const res = await startupRead(adapter.load(), 'Reading saved account data');
        if (!res.ok) {
          set({ status: 'load-error', loadError: res.error, persistenceBlocked: true });
          return;
        }
        if (!res.json) {
          // A new profile: empty, but with the shared settings (theme, edits, ...).
          const fresh = await startupRead(withShared(adapter, emptyAccount()), 'Reading shared settings');
          const built = buildGd(fresh.gameDataOverride, fresh.gameDataEdits);
          set({ status: 'ready', persistenceBlocked: false, account: fresh, gd: built.gd, gdOverrideError: built.error, recoveredFrom: null });
          await get().refreshPortraits();
          return;
        }
        let raw: unknown;
        try {
          raw = JSON.parse(res.json);
        } catch (err) {
          set({ status: 'load-error', loadError: `Saved data is not valid JSON: ${(err as Error).message}`, persistenceBlocked: true });
          return;
        }
        let parsed = parseAccount(raw);
        let sourceJson = res.json;
        let fallbackNotice: string | null = null;
        if (!parsed.ok) {
          // Valid JSON that fails the data check (the owner, 2026-11-20): open the newest readable backup instead of
          // blocking, after keeping the unreadable file. A file saved by a newer app version stays a hard stop.
          const firstProblem = parsed.error.split('\n')[0];
          const fallback = parsed.newer ? null : await newestReadableBackup(adapter);
          if (!fallback) {
            set({ status: 'load-error', loadError: parsed.error, persistenceBlocked: true });
            return;
          }
          const kept = await keepUnreadable(adapter);
          if (!kept.ok) {
            set({ status: 'load-error', loadError: `${parsed.error}\n\n${kept.error}`, persistenceBlocked: true });
            return;
          }
          parsed = fallback.parsed;
          sourceJson = fallback.json;
          fallbackNotice = `Your saved data could not be read (${firstProblem}). The newest backup (${fallback.info.kind}, ${fallback.info.createdAt.slice(0, 16).replace('T', ' ')}) was opened instead, and the unreadable file was kept in the data folder. Recent changes after that backup are not included.`;
        }
        if (!parsed.ok) return;
        const account = await startupRead(withShared(adapter, parsed.value.account), 'Reading shared settings');
        const { gd, error } = buildGd(account.gameDataOverride, account.gameDataEdits);
        const filled = fillWeightedBasis(gd, account);
        const loaded = filled ? { ...account, optimizerConfigs: filled } : account;
        set({
          status: 'ready',
          persistenceBlocked: false,
          account: loaded,
          gd,
          gdOverrideError: error,
          recoveredFrom: res.recoveredFrom ?? null,
          migratedFrom: parsed.value.migratedFrom,
          loadNotices: fallbackNotice ? [fallbackNotice, ...parsed.value.issues] : parsed.value.issues,
          save: { state: 'saved', at: parsed.value.account.savedAt, error: null },
        });
        if (parsed.value.migratedFrom !== null) {
          // Keep a copy of the pre-migration file before writing the upgraded format.
          await adapter.createBackup('pre-restore', `before migration from v${parsed.value.migratedFrom}`, sourceJson ?? undefined);
          scheduleSave();
        } else if (parsed.value.issues.length || filled || fallbackNotice) scheduleSave();
        await get().refreshPortraits();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        set({ status: 'load-error', startupError: message, loadError: message, persistenceBlocked: true });
        if (typeof window !== 'undefined' && window.czno) {
          void window.czno.app.log({ kind: 'startup', message: 'Account initialization failed.', details: message }).catch(() => undefined);
        }
      }
    },

    async flush() {
      if (saveTimer) {
        clearTimeout(saveTimer);
        await doSave();
      } else {
        if (savePromise) await savePromise;
        if (get().save.state === 'error') await doSave();
      }
    },

    addFragments(frags, label = 'Add fragments') {
      mutateInventory(label, (inv) => [...inv, ...frags]);
    },
    updateFragment(id, patch) {
      mutateInventory('Edit fragment', (inv) => inv.map((f) => (f.id === id ? { ...f, ...patch, id: f.id, updatedAt: nowIso() } : f)));
    },
    updateFragments(ids, patch, label = 'Edit fragments') {
      const idSet = new Set(ids);
      mutateInventory(label, (inv) => inv.map((f) => (idSet.has(f.id) ? { ...f, ...(typeof patch === 'function' ? patch(f) : patch), id: f.id, updatedAt: nowIso() } : f)));
    },
    deleteFragments(ids) {
      const idSet = new Set(ids);
      mutateInventory(`Delete ${ids.length} fragment(s)`, (inv) => inv.filter((f) => !idSet.has(f.id)));
      // Keep saved-build references: missing pieces are shown honestly, and Undo reconnects them.
    },
    duplicateFragment(id) {
      const src = get().account.inventory.find((f) => f.id === id);
      if (!src) return null;
      const copy: Fragment = { ...src, id: newId(), equippedBy: null, reservedFor: null, source: { kind: 'manual', at: nowIso() }, createdAt: nowIso(), updatedAt: nowIso() };
      mutateInventory('Duplicate fragment', (inv) => [...inv, copy]);
      return copy.id;
    },
    equip(characterId, fragmentId) {
      const f = get().account.inventory.find((x) => x.id === fragmentId);
      if (!f) return;
      mutateInventory('Equip fragment', (inv) => applySlots(inv, characterId, { [f.slot]: fragmentId }).inventory);
    },
    unequip(fragmentIds) {
      const idSet = new Set(fragmentIds);
      mutateInventory('Unequip', (inv) => inv.map((f) => (idSet.has(f.id) && f.equippedBy ? { ...f, equippedBy: null, updatedAt: nowIso() } : f)));
    },
    applySlots(characterId, slots, label = 'Apply build') {
      mutateInventory(label, (inv) => applySlots(inv, characterId, slots).inventory);
    },
    async applyEquipmentScan(added, assignments, levels = {}, affinity = {}, partners = {}, egos = {}) {
      const { adapter } = get();
      await get().flush();
      if (adapter && !get().persistenceBlocked) await adapter.createBackup('pre-import', 'before applying equipment read from the game', JSON.stringify(get().account));
      mutateInventory('Apply equipment from the game', (inv) => {
        let next = [...inv, ...added.map((f) => markValueCheck(get().gd, f))];
        for (const [characterId, slots] of Object.entries(assignments)) next = applySlots(next, characterId, slots).inventory;
        return next;
      });
      // Characters read in game are owned; keep the level and Affinity bonus the game showed.
      for (const characterId of new Set([...Object.keys(assignments), ...Object.keys(affinity), ...Object.keys(egos)])) {
        const cur = charState(characterId);
        const lv = levels[characterId];
        const aff = affinity[characterId];
        const ego = egos[characterId];
        get().updateCharacter(characterId, { owned: true, ...(lv ? { level: lv } : {}), ...(aff ? { affection: { ...aff } } : {}), ...(ego !== undefined ? { ego } : {}), ownedAt: cur.ownedAt ?? nowIso() });
      }
      // Partners as the game showed them: the equipped copy is updated, or another owned copy of that partner
      // (one nobody else uses first) is equipped, or a new copy is added.
      for (const [characterId, read] of Object.entries(partners)) {
        if (read === null) {
          get().equipPartner(characterId, null);
          continue;
        }
        const progress = {
          ...(read.level ? { level: read.level } : {}),
          ...(read.promotion !== null ? { ascend: read.promotion } : {}),
          ...(read.ego !== null ? { limitBreak: read.ego } : {}),
        };
        const { account } = get();
        const current = account.partners.find((p) => p.id === charState(characterId).partnerInstanceId);
        if (current?.partnerId === read.partnerId) {
          get().updatePartner(current.id, progress);
          continue;
        }
        const used = new Set(Object.values(account.characters).map((c) => c.partnerInstanceId).filter(Boolean));
        const copies = account.partners.filter((p) => p.partnerId === read.partnerId);
        const copy = copies.find((p) => !used.has(p.id) && p.level === read.level) ?? copies.find((p) => !used.has(p.id)) ?? copies[0];
        const id = copy?.id ?? get().addPartner(read.partnerId, progress);
        if (copy) get().updatePartner(copy.id, progress);
        get().equipPartner(characterId, id, true);
      }
      await get().flush();
    },
    unequipAll(characterId) {
      mutateInventory('Unequip all', (inv) => unequipAllOp(inv, characterId).inventory);
    },
    async applyRosterPlan(assignments, recommendations = {}) {
      const { adapter } = get();
      const verifyChoices = () => {
        for (const [cid, choice] of Object.entries(recommendations)) {
          if (!choice.automatic) continue;
          if (get().account.characters[cid]?.activeProfileId) throw new Error('A recommendation was selected after this plan was made. Run Optimize roster again; your selection was kept.');
          if (!get().gd.profiles.some(p => p.id === choice.profileId && p.characterId === cid)) throw new Error('A planned recommendation is no longer available. Run Optimize roster again.');
        }
      };
      verifyChoices();
      if (!adapter || get().persistenceBlocked) throw new Error('Account storage is unavailable. Nothing was applied.');
      await get().flush();
      if (get().save.state === 'error') throw new Error('Save your account successfully before applying the plan.');
      const backup = await adapter.createBackup('safety', 'before Optimize roster', JSON.stringify(get().account));
      if (!backup.ok) throw new Error(`The safety backup failed: ${backup.error}. Nothing was applied.`);
      verifyChoices();
      mutateInventory('Optimize roster', (inv) => {
        let next = inv;
        for (const [characterId, slots] of Object.entries(assignments)) next = applySlots(next, characterId, slots).inventory;
        return next;
      });
      const { account } = get();
      const characters = { ...account.characters };
      const optimizerConfigs = { ...account.optimizerConfigs };
      for (const [cid, choice] of Object.entries(recommendations)) {
        if (!choice.automatic) continue;
        characters[cid] = { ...charState(cid), automaticProfileId: choice.profileId };
        optimizerConfigs[cid] = choice.config;
      }
      commit({ ...account, characters, optimizerConfigs });
      await get().flush();
    },
    async clearAllBuilds() {
      const { adapter, gd } = get();
      if (!adapter || get().persistenceBlocked) throw new Error('Account storage is unavailable. Nothing was reset.');
      await get().flush();
      if (get().save.state === 'error') throw new Error('Save your account successfully before resetting builds.');
      const backup = await adapter.createBackup('safety', 'before clearing all builds', JSON.stringify(get().account));
      if (!backup.ok) throw new Error(`The safety backup failed: ${backup.error}. Nothing was reset.`);
      const fragments = get().account.inventory.filter((f) => f.equippedBy).length;
      // Partners too, including manual partner stats (they count whenever no partner card is equipped).
      // Imported pieces, progression, roster priority and locks stay; saved presets are reset too.
      const { account } = get();
      let partners = 0;
      const changed: Record<string, { before: ResetPartnerFields; after: ResetPartnerFields }> = {};
      const characters = Object.fromEntries(
        Object.entries(account.characters).map(([cid, c]) => {
          const manual = defaultCharacterState(gd, cid).partner;
          if (c.partnerInstanceId || JSON.stringify(c.partner) !== JSON.stringify(manual)) {
            partners++;
            changed[cid] = { before: { partnerInstanceId: c.partnerInstanceId, partner: c.partner }, after: { partnerInstanceId: null, partner: manual } };
          }
          return [cid, { ...c, partnerInstanceId: null, partner: manual }];
        }),
      );
      const savedBuilds = account.loadouts.length;
      // Q5: partners and saved builds join the fragment step, so Undo (the toast button or Ctrl+Z) brings back all three together.
      // The step is built once with the extra change attached (not patched afterwards), so it stays one step even when the 100-step history is full.
      const reset: ExtraChange | undefined = partners > 0 || savedBuilds > 0 ? { reset: { characters: changed, loadouts: account.loadouts } } : undefined;
      mutateInventory('Clear all builds', (inv) => inv.map((f) => (f.equippedBy ? { ...f, equippedBy: null, updatedAt: nowIso() } : f)), reset);
      commit({ ...get().account, characters, loadouts: [] });
      await get().flush();
      return { fragments, partners, savedBuilds };
    },
    undo() {
      const { past, future, account } = get();
      const entry = past[past.length - 1];
      if (!entry) return;
      set({ past: past.slice(0, -1), future: [...future, entry] });
      commit(applyExtraChange({ ...account, inventory: applyMap(account.inventory, entry.before) }, entry.extra, 'before'));
    },
    redo() {
      const { past, future, account } = get();
      const entry = future[future.length - 1];
      if (!entry) return;
      set({ future: future.slice(0, -1), past: [...past, entry] });
      commit(applyExtraChange({ ...account, inventory: applyMap(account.inventory, entry.after) }, entry.extra, 'after'));
    },
    loadSampleData() {
      const frags = generateFragments(get().gd, { count: 240, seed: Date.now() % 100000, idPrefix: 'sample', sourceKind: 'sample' });
      mutateInventory('Load sample inventory', (inv) => [...inv, ...frags]);
      const account = get().account;
      const characters = Object.values(account.characters).some((c) => c.owned) ? account.characters : Object.fromEntries(get().gd.characters.map((c) => [c.id, { ...defaultCharacterState(get().gd, c.id), ...account.characters[c.id], owned: true }]));
      commit({ ...account, characters, settings: { ...account.settings, sampleDataLoaded: true } });
      return frags.length;
    },
    removeSampleData() {
      const n = get().account.inventory.filter((f) => f.source.kind === 'sample').length;
      mutateInventory('Remove sample inventory', (inv) => inv.filter((f) => f.source.kind !== 'sample'));
      commit({ ...get().account, settings: { ...get().account.settings, sampleDataLoaded: false } });
      return n;
    },

    updateCharacter(characterId, patch) {
      const { account } = get();
      const cur = charState(characterId);
      // Remember when a character first becomes owned (for 'Recently added' on the Dashboard).
      const ownedAt = patch.owned && !cur.owned && !cur.ownedAt ? nowIso() : cur.ownedAt;
      commit({ ...account, characters: { ...account.characters, [characterId]: { ...cur, ownedAt, ...patch, characterId } } });
    },
    addPartner(partnerId, progress) {
      const t = nowIso();
      const inst: PartnerInstance = { id: newId('partner'), partnerId, level: 60, ascend: 5, limitBreak: 0, locked: false, notes: '', ...progress, createdAt: t, updatedAt: t };
      const { account } = get();
      commit({ ...account, partners: [...account.partners, inst] });
      return inst.id;
    },
    updatePartner(id, patch) {
      const { account } = get();
      commit({ ...account, partners: account.partners.map((p) => (p.id === id ? { ...p, ...patch, id, updatedAt: nowIso() } : p)) });
    },
    deletePartner(id) {
      const { account, past, gd } = get();
      const inst = account.partners.find((p) => p.id === id);
      const characters = Object.fromEntries(Object.entries(account.characters).map(([cid, c]) => [cid, c.partnerInstanceId === id ? { ...c, partnerInstanceId: null } : c]));
      if (inst) {
        const holders = Object.values(account.characters).filter((c) => c.partnerInstanceId === id).map((c) => c.characterId);
        set({ past: [...past, { label: `Remove ${gd.partnerById[inst.partnerId]?.name ?? 'partner'}`, before: new Map(), after: new Map(), extra: { partner: { before: inst, after: null, holders } } }].slice(-100), future: [] });
      }
      commit({ ...account, characters, partners: account.partners.filter((p) => p.id !== id) });
    },
    equipPartner(characterId, instanceId, moveFromOthers = false) {
      const { account } = get();
      const characters = { ...account.characters };
      if (instanceId && moveFromOthers) {
        for (const [cid, c] of Object.entries(characters)) if (cid !== characterId && c.partnerInstanceId === instanceId) characters[cid] = { ...c, partnerInstanceId: null };
      }
      characters[characterId] = { ...charState(characterId), partnerInstanceId: instanceId, characterId };
      commit({ ...account, characters });
    },
    markRecentCharacter(characterId) {
      const { account } = get();
      const recent = [characterId, ...account.settings.recentCharacters.filter((c) => c !== characterId)].slice(0, 8);
      if (recent.join() === account.settings.recentCharacters.join()) return;
      commit({ ...account, settings: { ...account.settings, recentCharacters: recent } });
    },
    saveLoadout(characterId, name, slots, origin, notes = '') {
      const id = newId('loadout');
      const t = nowIso();
      const { account } = get();
      commit({ ...account, loadouts: [...account.loadouts, { id, characterId, name: name.trim() || 'Loadout', slots, origin, notes, createdAt: t, updatedAt: t }] });
      return id;
    },
    updateLoadout(id, patch) {
      const { account } = get();
      commit({ ...account, loadouts: account.loadouts.map((l) => (l.id === id ? { ...l, ...patch, id, updatedAt: nowIso() } : l)) });
    },
    deleteLoadout(id) {
      const { account, past } = get();
      const loadout = account.loadouts.find((l) => l.id === id);
      if (loadout) set({ past: [...past, { label: `Delete saved build "${loadout.name}"`, before: new Map(), after: new Map(), extra: { loadout: { before: loadout, after: null } } }].slice(-100), future: [] });
      commit({ ...account, loadouts: account.loadouts.filter((l) => l.id !== id) });
    },
    duplicateLoadout(id) {
      const { account } = get();
      const src = account.loadouts.find((l) => l.id === id);
      if (!src) return null;
      const copy = { ...src, id: newId('loadout'), name: `${src.name} (copy)`, createdAt: nowIso(), updatedAt: nowIso() };
      commit({ ...account, loadouts: [...account.loadouts, copy] });
      return copy.id;
    },
    saveCustomProfile(profile) {
      const { account } = get();
      const p = { ...profile, custom: true, updatedAt: nowIso() };
      const exists = account.customProfiles.some((x) => x.id === p.id);
      commit({ ...account, customProfiles: exists ? account.customProfiles.map((x) => (x.id === p.id ? p : x)) : [...account.customProfiles, p] });
    },
    deleteCustomProfile(id) {
      const { account } = get();
      const characters = Object.fromEntries(Object.entries(account.characters).map(([k, c]) => [k, c.activeProfileId === id ? { ...c, activeProfileId: null } : c]));
      commit({ ...account, customProfiles: account.customProfiles.filter((p) => p.id !== id), characters });
    },
    setOptimizerConfig(characterId, cfg) {
      const { account } = get();
      commit({ ...account, optimizerConfigs: { ...account.optimizerConfigs, [characterId]: cfg } });
    },
    clearOptimizerConfig(characterId) {
      const { account } = get();
      if (!(characterId in account.optimizerConfigs)) return;
      const { [characterId]: _removed, ...rest } = account.optimizerConfigs;
      commit({ ...account, optimizerConfigs: rest });
    },
    updateSettings(patch) {
      const { account } = get();
      commit({ ...account, settings: { ...account.settings, ...patch } });
    },

    async applyImportPlan(plan, options) {
      const { adapter, account } = get();
      await get().flush();
      if (adapter) await adapter.createBackup(options.mode === 'restore-backup' ? 'pre-restore' : 'pre-import', `before importing ${plan.fileName}`, JSON.stringify(account));
      const { account: next, summary } = applyImport(account, plan, options);
      const { gd, error } = buildGd(next.gameDataOverride, next.gameDataEdits);
      set({ past: [], future: [], gd, gdOverrideError: error });
      commit(next);
      await get().flush();
      return summary;
    },
    async createBackup(label) {
      const { adapter } = get();
      if (!adapter) return null;
      await get().flush();
      const res = await adapter.createBackup('manual', label, JSON.stringify({ ...get().account, savedAt: nowIso() }));
      if (res.ok) {
        get().updateSettings({ lastManualBackupAt: nowIso() });
        return res.backup;
      }
      throw new Error(res.error);
    },
    async listBackups() {
      const { adapter } = get();
      return adapter ? adapter.listBackups() : [];
    },
    async restoreFromJson(json, label) {
      let raw: unknown;
      try {
        raw = JSON.parse(json);
      } catch {
        return { ok: false, error: 'The backup is not valid JSON.' };
      }
      const inner = raw && typeof raw === 'object' && (raw as { format?: string }).format === 'czno-optimizer' ? (raw as { data?: { account?: unknown } }).data?.account : raw;
      const parsed = parseAccount(inner);
      if (!parsed.ok) return parsed;
      const { adapter, account, persistenceBlocked } = get();
      if (adapter && persistenceBlocked) {
        const kept = await keepUnreadable(adapter);
        if (!kept.ok) return kept;
      }
      if (adapter && !persistenceBlocked) {
        try {
          const backup = await adapter.createBackup('pre-restore', `before restoring ${label}`, JSON.stringify(account));
          if (!backup.ok) return { ok: false, error: `Restore stopped: backup failed. ${backup.error}` };
        } catch (error) {
          return { ok: false, error: `Restore stopped: backup failed. ${error instanceof Error ? error.message : String(error)}` };
        }
      }
      const { gd, error } = buildGd(parsed.value.account.gameDataOverride, parsed.value.account.gameDataEdits);
      set({ persistenceBlocked: false, status: 'ready', loadError: null, past: [], future: [], gd, gdOverrideError: error });
      const filled = fillWeightedBasis(gd, parsed.value.account);
      commit(filled ? { ...parsed.value.account, optimizerConfigs: filled } : parsed.value.account);
      await get().flush();
      return { ok: true };
    },
    async startFresh() {
      const { adapter, persistenceBlocked } = get();
      if (adapter && persistenceBlocked) {
        const kept = await keepUnreadable(adapter);
        if (!kept.ok) return kept;
      }
      set({ persistenceBlocked: false, status: 'ready', loadError: null, past: [], future: [], gd: bundledGameData(), gdOverrideError: null });
      commit(emptyAccount());
      await get().flush();
      return { ok: true };
    },
    setGameDataOverride(raw) {
      const { account } = get();
      if (raw === null) {
        set({ gd: buildGd(null, account.gameDataEdits).gd, gdOverrideError: null });
        const { gameDataOverride: _drop, ...rest } = account;
        commit({ ...rest } as AccountDocument);
        return { ok: true };
      }
      const parsed = zGameDataOverride.safeParse(raw);
      if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('\n') };
      const { data, errors } = buildGameData(applyGameDataEdits(BUNDLED_RAW, account.gameDataEdits), parsed.data as GameDataOverride);
      if (!data) return { ok: false, error: errors.slice(0, 8).join('\n') };
      set({ gd: data, gdOverrideError: null });
      commit({ ...account, gameDataOverride: parsed.data });
      return { ok: true };
    },
    setGameDataEdit(key, value) {
      const { account } = get();
      const edits = { ...(account.gameDataEdits ?? {}) };
      if (value === null) delete edits[key];
      else edits[key] = value;
      const override = account.gameDataOverride ? zGameDataOverride.safeParse(account.gameDataOverride) : null;
      const { data, errors } = buildGameData(applyGameDataEdits(BUNDLED_RAW, edits), override?.success ? (override.data as GameDataOverride) : null);
      if (!data) return { ok: false, error: errors.slice(0, 3).join('\n') };
      set({ gd: data, gdOverrideError: null });
      const { gameDataEdits: _drop, ...rest } = account;
      commit(Object.keys(edits).length ? { ...rest, gameDataEdits: edits } : (rest as AccountDocument));
      return { ok: true };
    },
    clearGameDataEdits(keys) {
      const { account } = get();
      const edits = { ...(account.gameDataEdits ?? {}) };
      for (const k of keys ?? Object.keys(edits)) delete edits[k];
      const { gameDataEdits: _drop, ...rest } = account;
      const next = Object.keys(edits).length ? { ...rest, gameDataEdits: edits } : (rest as AccountDocument);
      const { gd, error } = buildGd(next.gameDataOverride, next.gameDataEdits);
      set({ gd, gdOverrideError: error });
      commit(next);
    },
    async refreshPortraits() {
      if (typeof window === 'undefined' || !window.czno) return;
      try {
        set({ portraits: await window.czno.portraits.list() });
      } catch {
        /* portraits are optional */
      }
    },
    profilesFor(characterId) {
      const { gd, account } = get();
      return [...(gd.profilesByCharacter[characterId] ?? []), ...account.customProfiles.filter((p) => p.characterId === characterId)];
    },
  };
});

