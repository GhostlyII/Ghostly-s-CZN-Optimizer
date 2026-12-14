import { markValueCheck, validateFragment, type FragmentDraft } from '../calc/rolls';
import type { GameData } from '../gameData';
import type { BuildProfile, CharacterState, Fragment, Loadout, PartnerInstance, SaveDataEntry, StatId } from '../types';
import { isHubCzn, parseHubCzn, type CharacterProgress } from './hubczn';
import { parseAccount, zCharacterState, zFragment, zLoadout, type AccountDocument } from '../../persistence/schema';
import { zProfile } from '../gameData/schema';
import { parseCsv } from './csv';
import { EXPORT_FORMAT } from './exportFormat';
import { adaptStatToSlot, resolveCharacter, resolveRarity, resolveSet, resolveSlot, resolveStat } from './names';

export type ImportFormat = 'czno-backup' | 'czno-inventory' | 'czno-profiles' | 'czno-loadouts' | 'account-file' | 'simple-json' | 'csv' | 'hub-czn' | 'screen-scan';

export interface PartnerImportPlan {
  incoming: PartnerInstance;
  status: 'new' | 'update' | 'unchanged';
  existingId?: string;
}

export interface ImportItemPlan {
  index: number;
  incoming: Fragment;
  /**
   * new: not in your inventory. update: same id, changed content. unchanged: same id and content (always skipped).
   * identical: a different piece whose stats match one you own (could be a real duplicate - your choice).
   */
  status: 'new' | 'update' | 'unchanged' | 'identical' | 'invalid';
  existingId?: string;
  errors: string[];
  warnings: string[];
}

export interface ImportPlan {
  fileName: string;
  format: ImportFormat;
  items: ImportItemPlan[];
  /** Full backups and data files: every piece as it is written when the whole file is restored (all new). `items` is matched to your inventory for "Add / update". */
  restoreItems?: ImportItemPlan[];
  characters?: Record<string, CharacterState>;
  loadouts?: Loadout[];
  customProfiles?: BuildProfile[];
  fullAccount?: AccountDocument;
  migratedFrom?: number | null;
  /** Partner cards from a game export, matched to your collection by game id. */
  partners?: PartnerImportPlan[];
  /** characterId -> partner gameUid (applied with "equipped by"). */
  partnerAssignments?: Record<string, string>;
  ownedCharacters?: string[];
  characterProgress?: Record<string, CharacterProgress>;
  /** 5.0.133: Save Data per character from account sync; each listed character's saves are replaced. */
  saveData?: Record<string, SaveDataEntry[]>;
  /** The snapshot holds every save: characters missing from it lost theirs. False: a partial list, only listed characters change. */
  saveDataComplete?: boolean;
  /** Character names for messages (characterId -> name). */
  characterNames?: Record<string, string>;
  messages: string[];
  counts: { total: number; new: number; update: number; unchanged: number; identical: number; invalid: number };
}

export interface ImportOptions {
  mode: 'merge' | 'replace-inventory' | 'restore-backup';
  /** What to do with fragments that have the same stats as one you already own (and no matching id). */
  identical: 'skip' | 'add';
  /** Apply "equipped by" assignments from the file. */
  importEquipment: boolean;
}

export interface ImportSummary {
  added: number;
  updated: number;
  skipped: number;
  invalid: number;
  unequipped: number;
  profiles: number;
  loadouts: number;
  messages: string[];
}

/** Largest file the Import page reads (the owner, 2026-11-20): real exports are far smaller; this only stops a wrong pick from freezing the window. */
export const IMPORT_MAX_BYTES = 100 * 1024 * 1024;
export function importTooBigMessage(name: string): string {
  return `"${name}" is larger than ${IMPORT_MAX_BYTES / (1024 * 1024)} MB, so it was not opened. Ghostly’s CZN Optimizer exports and backups are much smaller: check that you picked the right file.`;
}

/** Pieces and counts the preview shows for the chosen mode: a restore or replace writes every piece, "Add / update" compares with your inventory. */
export function previewForMode(plan: ImportPlan, mode: ImportOptions['mode']): { items: ImportItemPlan[]; counts: ImportPlan['counts'] } {
  if (plan.restoreItems && mode !== 'merge') return { items: plan.restoreItems, counts: counts(plan.restoreItems) };
  return { items: plan.items, counts: plan.counts };
}

/** Partner copies the chosen mode would bring in: a restore brings every partner in the backup; other modes only what the plan lists. */
export function previewPartnerCount(plan: ImportPlan, mode: ImportOptions['mode']): number {
  if (plan.fullAccount && mode === 'restore-backup') return plan.fullAccount.partners.length;
  return plan.partners?.length ?? 0;
}

/** A merge may update roster/progression/settings even when no fragment rows change. */
export function hasImportChanges(plan: ImportPlan, options: ImportOptions): boolean {
  if (options.mode === 'restore-backup') return !!plan.fullAccount;
  if (options.mode === 'replace-inventory') return true;
  return plan.counts.new + plan.counts.update + (options.identical === 'add' ? plan.counts.identical : 0) > 0
    || !!plan.customProfiles?.length || !!plan.loadouts?.length || !!Object.keys(plan.characters ?? {}).length
    || !!plan.partners?.some(p => p.status !== 'unchanged') || !!plan.ownedCharacters?.length
    || !!Object.keys(plan.characterProgress ?? {}).length
    || !!Object.keys(plan.saveData ?? {}).length
    || (options.importEquipment && !!Object.keys(plan.partnerAssignments ?? {}).length);
}

/** Content key used to spot possible duplicates. Different ids with the same key are still separate pieces. */
export function fragmentKey(f: Pick<Fragment, 'slot' | 'setId' | 'rarity' | 'level' | 'mainStat' | 'substats'>): string {
  const subs = [...f.substats].map((s) => `${s.stat}:${s.value}`).sort().join(',');
  return `${f.slot}|${f.setId}|${f.rarity}|${f.level}|${f.mainStat.stat}:${f.mainStat.value}|${subs}`;
}

function sameContent(a: Fragment, b: Fragment): boolean {
  return fragmentKey(a) === fragmentKey(b) && a.locked === b.locked && (a.equippedBy ?? null) === (b.equippedBy ?? null) && a.notes === b.notes && a.tags.join('|') === b.tags.join('|');
}

let idCounter = 0;
export function newId(prefix = 'frag'): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${rand}`;
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim().replace('%', '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function bool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return typeof v === 'string' && ['yes', 'true', '1', 'y', 'locked'].includes(v.trim().toLowerCase());
}

/** Convert one record in the lenient "simple" format (JSON object or CSV row) into a fragment. */
export function fromSimple(gd: GameData, raw: Record<string, unknown>, now: string): { fragment: Fragment | null; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const slot = resolveSlot(gd, String(raw.slot ?? raw.type ?? ''));
  if (!slot) errors.push(`Unknown slot "${String(raw.slot ?? '')}".`);
  const setRaw = String(raw.set ?? raw.setName ?? raw.setId ?? '');
  const setId = resolveSet(gd, setRaw);
  if (!setId) errors.push(`Unknown set "${setRaw}".`);
  const rarity = resolveRarity(gd, String(raw.rarity ?? ''));
  if (!rarity) errors.push(`Unknown rarity "${String(raw.rarity ?? '')}".`);
  const level = num(raw.level ?? raw.enhancement ?? raw.enhance ?? 0);
  if (level === null) errors.push('Level is not a number.');

  let mainStatRaw: unknown = raw.main_stat ?? raw.mainStat ?? raw.main;
  let mainValueRaw: unknown = raw.main_value ?? raw.mainValue;
  if (mainStatRaw && typeof mainStatRaw === 'object') {
    const m = mainStatRaw as Record<string, unknown>;
    mainValueRaw = m.value;
    mainStatRaw = m.stat;
  }
  let mainStat = mainStatRaw ? resolveStat(gd, String(mainStatRaw)) : null;
  if (!mainStat && slot && gd.slotById[slot].fixedMainStat) mainStat = gd.slotById[slot].mainStats[0];
  if (!mainStat) errors.push(`Unknown main stat "${String(mainStatRaw ?? '')}".`);
  if (mainStat && slot) mainStat = adaptStatToSlot(gd, mainStat, slot, true);
  const mainValue = num(mainValueRaw);
  if (mainValue === null) errors.push('Main stat value is missing or not a number.');

  const subs: { stat: StatId; value: number }[] = [];
  const subList: unknown[] = Array.isArray(raw.subs) ? raw.subs : Array.isArray(raw.substats) ? raw.substats : [];
  const pairs: [unknown, unknown][] = subList.map((s) => (Array.isArray(s) ? [s[0], s[1]] : [(s as Record<string, unknown>)?.stat, (s as Record<string, unknown>)?.value]));
  for (let i = 1; i <= 4; i++) if (raw[`sub${i}_stat`] !== undefined) pairs.push([raw[`sub${i}_stat`], raw[`sub${i}_value`]]);
  for (const [st, val] of pairs) {
    if ((st === undefined || st === null || String(st).trim() === '') && (val === undefined || val === null || String(val).trim() === '')) continue;
    const stat = resolveStat(gd, String(st ?? ''));
    const value = num(val);
    if (!stat) errors.push(`Unknown sub-stat "${String(st ?? '')}".`);
    else if (value === null) errors.push(`Sub-stat ${String(st)} has no numeric value.`);
    else subs.push({ stat, value });
  }

  const eqRaw = raw.equipped_by ?? raw.equippedBy ?? raw.equipped ?? raw.character ?? null;
  const equippedBy = eqRaw ? resolveCharacter(gd, String(eqRaw)) : null;
  if (eqRaw && !equippedBy) warnings.push(`Unknown character "${String(eqRaw)}" in "equipped by"; the fragment will be unassigned.`);
  const resRaw = raw.reserved_for ?? raw.reservedFor ?? null;
  const reservedFor = resRaw ? resolveCharacter(gd, String(resRaw)) : null;
  if (resRaw && !reservedFor) warnings.push(`Unknown character "${String(resRaw)}" in "reserved for".`);
  const tags = Array.isArray(raw.tags) ? raw.tags.map(String) : typeof raw.tags === 'string' && raw.tags ? raw.tags.split(/[;,]/).map((t) => t.trim()).filter(Boolean) : [];

  if (errors.length || !slot || !setId || !rarity || level === null || !mainStat || mainValue === null) return { fragment: null, errors, warnings };
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 100) : newId();
  return {
    fragment: {
      id,
      slot,
      setId,
      rarity,
      level,
      mainStat: { stat: mainStat, value: mainValue },
      substats: subs,
      locked: bool(raw.locked),
      favorite: bool(raw.favorite),
      equippedBy,
      reservedFor,
      tags: tags.slice(0, 30),
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 2000) : '',
      source: { kind: 'import', at: now },
      createdAt: now,
      updatedAt: now,
    },
    errors,
    warnings,
  };
}

/** Like fragmentKey, but with values rounded the way the game shows them (screen reads are rounded). */
export function displayKey(gd: GameData, f: Pick<Fragment, 'slot' | 'setId' | 'rarity' | 'level' | 'mainStat' | 'substats'>): string {
  const r = (stat: StatId, v: number) => {
    const d = gd.statById[stat]?.decimals ?? 1;
    return Math.round(v * 10 ** d) / 10 ** d;
  };
  return fragmentKey({ ...f, mainStat: { stat: f.mainStat.stat, value: r(f.mainStat.stat, f.mainStat.value) }, substats: f.substats.map((s) => ({ stat: s.stat, value: r(s.stat, s.value) })) });
}

function planItems(
  gd: GameData,
  account: AccountDocument,
  incoming: { fragment: Fragment | null; errors: string[]; warnings: string[] }[],
  idsMeaningful: boolean,
  keyOf: (f: Fragment) => string = fragmentKey,
): ImportItemPlan[] {
  const byId = new Map(account.inventory.map((f) => [f.id, f]));
  const byKey = new Map<string, Fragment[]>();
  for (const f of account.inventory) {
    const k = keyOf(f);
    byKey.set(k, [...(byKey.get(k) ?? []), f]);
  }
  const claimed = new Set<string>();
  return incoming.map((inc, index) => {
    if (!inc.fragment) {
      return { index, incoming: placeholder(), status: 'invalid', errors: inc.errors, warnings: inc.warnings };
    }
    const v = validateFragment(gd, inc.fragment);
    // A value that fails the roll check does not stop the import: the piece is kept and marked so the player can check it.
    const f = v.rollErrors.length ? markValueCheck(gd, inc.fragment) : inc.fragment;
    const errors = [...inc.errors, ...v.errors.filter((e) => !v.rollErrors.includes(e))];
    const warnings = [...inc.warnings, ...v.rollErrors.map((e) => `Values look wrong - check this piece. ${e}`), ...v.warnings];
    if (errors.length) return { index, incoming: f, status: 'invalid', errors, warnings };
    if (idsMeaningful && byId.has(f.id)) {
      const existing = byId.get(f.id)!;
      claimed.add(existing.id);
      return { index, incoming: f, status: sameContent(existing, f) ? 'unchanged' : 'update', existingId: f.id, errors, warnings };
    }
    const twins = (byKey.get(keyOf(f)) ?? []).filter((x) => !claimed.has(x.id));
    if (twins.length) {
      claimed.add(twins[0].id);
      return { index, incoming: idsMeaningful ? f : { ...f, id: newId() }, status: 'identical', existingId: twins[0].id, errors, warnings: [...warnings, 'Same stats as a fragment you already have.'] };
    }
    const fresh = idsMeaningful && !byId.has(f.id) ? f : { ...f, id: byId.has(f.id) ? newId() : f.id };
    return { index, incoming: fresh, status: 'new', errors, warnings };
  });
}

function placeholder(): Fragment {
  const t = new Date(0).toISOString();
  return {
    id: '(invalid)',
    slot: 'shock',
    setId: '',
    rarity: 'legendary',
    level: 0,
    mainStat: { stat: 'atkFlat', value: 0 },
    substats: [],
    locked: false,
    favorite: false,
    equippedBy: null,
    reservedFor: null,
    tags: [],
    notes: '',
    source: { kind: 'import', at: t },
    createdAt: t,
    updatedAt: t,
  };
}

function counts(items: ImportItemPlan[]): ImportPlan['counts'] {
  return {
    total: items.length,
    new: items.filter((i) => i.status === 'new').length,
    update: items.filter((i) => i.status === 'update').length,
    unchanged: items.filter((i) => i.status === 'unchanged').length,
    identical: items.filter((i) => i.status === 'identical').length,
    invalid: items.filter((i) => i.status === 'invalid').length,
  };
}

/**
 * Plan for fragments read from the game screen. Scanned pieces have no game id, so each one is
 * matched by its stats: a piece you already own (e.g. from a hub-czn import) shows as "identical".
 */
export function planScan(gd: GameData, account: AccountDocument, drafts: FragmentDraft[], label: string): ImportPlan {
  const now = new Date().toISOString();
  const incoming = drafts.map((d) => ({
    fragment: {
      ...d,
      substats: d.substats.map((s) => ({ ...s })),
      id: newId(),
      locked: false,
      favorite: false,
      equippedBy: null,
      reservedFor: null,
      tags: [],
      notes: '',
      source: { kind: 'ocr' as const, at: now },
      createdAt: now,
      updatedAt: now,
    },
    errors: [],
    warnings: [],
  }));
  const items = planItems(gd, account, incoming, false, (f) => displayKey(gd, f));
  return {
    fileName: label,
    format: 'screen-scan',
    items,
    messages: ['Read from the game screen. Pieces with the same stats as one you already own are listed as identical.'],
    counts: counts(items),
  };
}

/** Read a file's text and describe what importing it would do. Never modifies the account. */
export function planImport(gd: GameData, account: AccountDocument, text: string, fileName: string): { ok: true; plan: ImportPlan } | { ok: false; error: string } {
  const now = new Date().toISOString();
  const trimmed = text.replace(/^﻿/, '').trim();
  if (!trimmed) return { ok: false, error: 'The file is empty.' };
  let json: unknown;
  let isJson = true;
  try {
    json = JSON.parse(trimmed);
  } catch {
    isJson = false;
  }

  if (!isJson) {
    const rows = parseCsv(trimmed);
    if (rows.length < 1 || !rows[0].some((h) => h.trim().toLowerCase() === 'slot')) {
      return { ok: false, error: 'The file is neither valid JSON nor a CSV with a "slot" column.' };
    }
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const records = rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
    const incoming = records.map((r) => fromSimple(gd, r, now));
    const items = planItems(gd, account, incoming, true);
    return { ok: true, plan: { fileName, format: 'csv', items, messages: [], counts: counts(items) } };
  }

  if (Array.isArray(json)) {
    const incoming = json.map((r) => (r && typeof r === 'object' ? fromSimple(gd, r as Record<string, unknown>, now) : { fragment: null, errors: ['Not an object.'], warnings: [] }));
    const items = planItems(gd, account, incoming, true);
    return { ok: true, plan: { fileName, format: 'simple-json', items, messages: [], counts: counts(items) } };
  }

  if (!json || typeof json !== 'object') return { ok: false, error: 'Unrecognized file contents.' };
  const obj = json as Record<string, unknown>;

  if (isHubCzn(obj)) {
    const parsed = parseHubCzn(gd, obj, now);
    const items = planItems(gd, account, parsed.fragments, true);
    const byUid = new Map(account.partners.filter((p) => p.gameUid).map((p) => [p.gameUid!, p]));
    const partners: PartnerImportPlan[] = parsed.partners.map((p) => {
      const ex = byUid.get(p.gameUid!);
      if (!ex) return { incoming: p, status: 'new' };
      const same = ex.partnerId === p.partnerId && ex.level === p.level && ex.ascend === p.ascend && ex.limitBreak === p.limitBreak;
      return { incoming: { ...p, id: ex.id, locked: ex.locked, notes: ex.notes, createdAt: ex.createdAt }, status: same ? 'unchanged' : 'update', existingId: ex.id };
    });
    const messages = [`Account data${parsed.captureTime ? ` captured ${parsed.captureTime}` : ''}. Pieces are matched by their game id, so importing a newer export updates them instead of adding copies.`, ...parsed.messages];
    return { ok: true, plan: { fileName, format: 'hub-czn', items, partners, partnerAssignments: parsed.partnerAssignments, ownedCharacters: parsed.ownedCharacters, characterProgress: parsed.characterProgress, ...(parsed.saveData ? { saveData: parsed.saveData, saveDataComplete: !!parsed.saveDataComplete, characterNames: Object.fromEntries(gd.characters.map((c) => [c.id, c.name])) } : {}), messages, counts: counts(items) } };
  }

  if (obj.format === EXPORT_FORMAT) {
    const data = (obj.data ?? {}) as Record<string, unknown>;
    if (typeof obj.version === 'number' && obj.version > 1) return { ok: false, error: `This file was exported by a newer version of Ghostly’s CZN Optimizer (format ${obj.version}).` };
    if (obj.kind === 'backup') {
      const parsed = parseAccount(data.account);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const acct = parsed.value.account;
      const restoreItems: ImportItemPlan[] = acct.inventory.map((f, index) => ({ index, incoming: f, status: 'new', errors: [], warnings: validateFragment(gd, f).warnings }));
      // Matched by id like every other file, so "Add / update" keeps one copy of pieces you already have.
      const items = planItems(gd, account, acct.inventory.map((f) => ({ fragment: f, errors: [], warnings: [] })), true);
      return {
        ok: true,
        plan: {
          fileName,
          format: 'czno-backup',
          items,
          restoreItems,
          fullAccount: acct,
          migratedFrom: parsed.value.migratedFrom,
          messages: [`Full backup from ${String(obj.exportedAt ?? 'an unknown date')} (app ${String(obj.appVersion ?? '?')}).`],
          counts: counts(items),
        },
      };
    }
    if (obj.kind === 'inventory') {
      const list = Array.isArray(data.inventory) ? data.inventory : [];
      const incoming = list.map((r) => {
        const z = zFragment.safeParse(r);
        if (z.success) return { fragment: z.data as Fragment, errors: [], warnings: [] };
        // Fall back to the lenient reader so slightly hand-edited files still import.
        return r && typeof r === 'object' ? fromSimple(gd, r as Record<string, unknown>, now) : { fragment: null, errors: ['Not an object.'], warnings: [] };
      });
      const items = planItems(gd, account, incoming, true);
      return { ok: true, plan: { fileName, format: 'czno-inventory', items, messages: [], counts: counts(items) } };
    }
    if (obj.kind === 'profiles') {
      const profiles: BuildProfile[] = [];
      const messages: string[] = [];
      for (const p of Array.isArray(data.customProfiles) ? data.customProfiles : []) {
        const z = zProfile.safeParse(p);
        if (z.success && gd.characterById[z.data.characterId]) profiles.push({ ...(z.data as BuildProfile), custom: true });
        else messages.push(`Skipped an invalid profile${z.success ? ` for unknown character ${z.data.characterId}` : ''}.`);
      }
      const chars: Record<string, CharacterState> = {};
      for (const [id, st] of Object.entries((data.characters ?? {}) as Record<string, unknown>)) {
        const z = zCharacterState.safeParse(st);
        if (z.success && gd.characterById[id]) chars[id] = z.data as CharacterState;
      }
      return { ok: true, plan: { fileName, format: 'czno-profiles', items: [], customProfiles: profiles, characters: chars, messages, counts: counts([]) } };
    }
    if (obj.kind === 'loadouts') {
      const loadouts: Loadout[] = [];
      const messages: string[] = [];
      for (const l of Array.isArray(data.loadouts) ? data.loadouts : []) {
        const z = zLoadout.safeParse(l);
        if (z.success && gd.characterById[z.data.characterId]) loadouts.push(z.data as Loadout);
        else messages.push('Skipped an invalid saved build.');
      }
      const known = new Set(account.inventory.map((f) => f.id));
      const missing = loadouts.filter((l) => Object.values(l.slots).some((id) => id && !known.has(id))).length;
      if (missing) messages.push(`${missing} saved build(s) reference fragments that are not in your inventory; those slots will show as missing.`);
      return { ok: true, plan: { fileName, format: 'czno-loadouts', items: [], loadouts, messages, counts: counts([]) } };
    }
    return { ok: false, error: `Unknown export kind "${String(obj.kind)}".` };
  }

  if ('schemaVersion' in obj && 'inventory' in obj) {
    const parsed = parseAccount(obj);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const acct = parsed.value.account;
    const restoreItems: ImportItemPlan[] = acct.inventory.map((f, index) => ({ index, incoming: f, status: 'new', errors: [], warnings: [] }));
    const items = planItems(gd, account, acct.inventory.map((f) => ({ fragment: f, errors: [], warnings: [] })), true);
    return { ok: true, plan: { fileName, format: 'account-file', items, restoreItems, fullAccount: acct, migratedFrom: parsed.value.migratedFrom, messages: ['This is a Ghostly’s CZN Optimizer data file (account.json).'], counts: counts(items) } };
  }

  const list = (Array.isArray(obj.fragments) ? obj.fragments : Array.isArray(obj.items) ? obj.items : null) as unknown[] | null;
  if (list) {
    const incoming = list.map((r) => (r && typeof r === 'object' ? fromSimple(gd, r as Record<string, unknown>, now) : { fragment: null, errors: ['Not an object.'], warnings: [] }));
    const items = planItems(gd, account, incoming, true);
    return { ok: true, plan: { fileName, format: 'simple-json', items, messages: [], counts: counts(items) } };
  }
  return { ok: false, error: 'Unrecognized JSON. Open "File formats and examples" on this page for the supported formats.' };
}

/** Key-order-independent JSON, to tell whether two records hold the same content. */
export function stableJson(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
}

const nameList = (names: string[]): string => (names.length > 5 ? `${names.slice(0, 5).map((n) => `"${n}"`).join(', ')} and ${names.length - 5} more` : names.map((n) => `"${n}"`).join(', '));

/** Apply an import plan. Returns a NEW account object; the input is never mutated. */
export function applyImport(account: AccountDocument, plan: ImportPlan, opts: ImportOptions): { account: AccountDocument; summary: ImportSummary } {
  const now = new Date().toISOString();
  const summary: ImportSummary = { added: 0, updated: 0, skipped: 0, invalid: 0, unequipped: 0, profiles: 0, loadouts: 0, messages: [] };

  if (opts.mode === 'restore-backup') {
    if (!plan.fullAccount) throw new Error('This file is not a full backup.');
    summary.added = plan.fullAccount.inventory.length;
    return { account: { ...plan.fullAccount, savedAt: now }, summary };
  }

  let inventory = opts.mode === 'replace-inventory' ? [] : account.inventory.map((f) => ({ ...f }));
  const index = new Map(inventory.map((f, i) => [f.id, i]));
  const occupied = new Map<string, string>(); // `${character}|${slot}` -> fragment id
  for (const f of inventory) if (f.equippedBy) occupied.set(`${f.equippedBy}|${f.slot}`, f.id);

  const assign = (f: Fragment): Fragment => {
    if (!opts.importEquipment || !f.equippedBy) return { ...f, equippedBy: opts.importEquipment ? f.equippedBy : null };
    const key = `${f.equippedBy}|${f.slot}`;
    const holder = occupied.get(key);
    if (holder && holder !== f.id) {
      const hi = index.get(holder);
      if (hi !== undefined) {
        inventory[hi] = { ...inventory[hi], equippedBy: null, updatedAt: now };
        summary.unequipped++;
      }
    }
    occupied.set(key, f.id);
    return f;
  };

  // A replace writes every piece the preview showed (restoreItems); only "Add / update" uses the compared plan.
  const writeItems = plan.restoreItems && opts.mode !== 'merge' ? plan.restoreItems : plan.items;
  for (const item of writeItems) {
    if (item.status === 'invalid') {
      summary.invalid++;
      continue;
    }
    if (item.status === 'unchanged' && opts.mode === 'merge') {
      summary.skipped++;
      continue;
    }
    if (item.status === 'identical' && opts.mode === 'merge' && opts.identical === 'skip') {
      summary.skipped++;
      continue;
    }
    const keep = item.incoming.source.kind === 'sample' || item.incoming.source.kind === 'ocr';
    const incoming: Fragment = { ...item.incoming, source: { ...item.incoming.source, kind: keep ? item.incoming.source.kind : 'import' }, updatedAt: now };
    if (item.status === 'update' && opts.mode === 'merge' && index.has(incoming.id)) {
      const i = index.get(incoming.id)!;
      const merged = assign({ ...incoming, createdAt: inventory[i].createdAt, equippedBy: opts.importEquipment ? incoming.equippedBy : inventory[i].equippedBy });
      inventory[i] = merged;
      summary.updated++;
      continue;
    }
    const id = index.has(incoming.id) ? newId() : incoming.id;
    const added = assign({ ...incoming, id });
    index.set(id, inventory.length);
    inventory.push(added);
    summary.added++;
  }
  inventory = inventory.filter(Boolean);

  const customProfiles = [...account.customProfiles];
  const replacedProfiles: string[] = [];
  for (const p of plan.customProfiles ?? []) {
    const i = customProfiles.findIndex((x) => x.id === p.id);
    if (i >= 0) {
      // A custom build type with the same id is replaced by the file's version (unchanged behaviour); say so when it was different.
      if (stableJson(customProfiles[i]) !== stableJson(p)) replacedProfiles.push(customProfiles[i].name);
      customProfiles[i] = p;
    } else customProfiles.push(p);
    summary.profiles++;
  }
  if (replacedProfiles.length) summary.messages.push(`Replaced ${replacedProfiles.length} of your custom build type${replacedProfiles.length === 1 ? '' : 's'} that had the same id as one in the file (the file's version now stands): ${nameList(replacedProfiles)}.`);
  const loadouts = [...account.loadouts];
  for (const l of plan.loadouts ?? []) {
    const i = loadouts.findIndex((x) => x.id === l.id);
    if (i >= 0) loadouts[i] = l;
    else loadouts.push(l);
    summary.loadouts++;
  }
  // Saved builds from the file that point at pieces which are not in the inventory (skipped, invalid or not in the file): kept as they are, but say so.
  const haveIds = new Set(inventory.map((f) => f.id));
  const dangling = (plan.loadouts ?? []).flatMap((l) => {
    const missing = Object.values(l.slots).filter((id) => id && !haveIds.has(id)).length;
    return missing ? [`${l.name} (${missing} piece${missing === 1 ? '' : 's'})`] : [];
  });
  if (dangling.length) summary.messages.push(`${dangling.length} saved build${dangling.length === 1 ? '' : 's'} point${dangling.length === 1 ? 's' : ''} at pieces that were not imported (skipped, invalid or not in the file), so those slots stay empty: ${nameList(dangling)}.`);
  const characters = { ...account.characters, ...(plan.characters ?? {}) };

  // Partner cards: merge by game id; never remove partners that are missing from the file.
  let partners = [...account.partners];
  const partnerIdByUid = new Map<string, string>();
  for (const p of account.partners) if (p.gameUid) partnerIdByUid.set(p.gameUid, p.id);
  let partnersAdded = 0;
  let partnersUpdated = 0;
  for (const pp of plan.partners ?? []) {
    if (pp.status === 'unchanged') continue;
    if (pp.status === 'update' && pp.existingId) {
      // Stats the player typed in stay while the card's progress is the same; a new level or Ego
      // changes the card, so the game data takes over again.
      const keep = (p: PartnerInstance) => p.statOverride && p.level === pp.incoming.level && p.ascend === pp.incoming.ascend && p.limitBreak === pp.incoming.limitBreak;
      partners = partners.map((p) => (p.id === pp.existingId ? { ...pp.incoming, ...(keep(p) ? { statOverride: p.statOverride } : {}), updatedAt: now } : p));
      partnersUpdated++;
    } else {
      const id = partners.some((p) => p.id === pp.incoming.id) ? newId('partner') : pp.incoming.id;
      partners.push({ ...pp.incoming, id });
      partnerIdByUid.set(pp.incoming.gameUid!, id);
      partnersAdded++;
    }
  }
  const touch = (cid: string, patch: Partial<CharacterState>) => {
    const cur = characters[cid] ?? zCharacterState.parse({ characterId: cid });
    characters[cid] = { ...cur, ...patch, characterId: cid } as CharacterState;
  };
  for (const cid of plan.ownedCharacters ?? []) {
    const prog = plan.characterProgress?.[cid];
    touch(cid, {
      owned: true,
      ownedAt: prog?.ownedAt ?? characters[cid]?.ownedAt ?? now,
      ...(prog ? { ego: prog.ego } : {}),
      ...(prog?.level ? { level: prog.level } : {}),
      // Exact Affinity bonus and Potential levels from account sync data (the game's own tables).
      ...(prog?.affection ? { affection: prog.affection } : {}),
      ...(prog?.promotion !== undefined ? { promotion: prog.promotion } : {}),
      ...(prog?.synchronized !== undefined ? { synchronized: prog.synchronized } : {}),
      ...(prog?.potentialLevels ? { potentialLevels: { ...(characters[cid]?.potentialLevels ?? {}), ...prog.potentialLevels } } : {}),
    });
  }
  // 5.0.133: a snapshot with Save Data carries every save; a character's list is replaced (a save deleted in the game goes),
  // and a pick that no longer exists falls back to the default.
  // With a complete snapshot, a character with saves in the app but none in it lost them all in the game.
  if (plan.saveData) {
    const resetPicks: string[] = [];
    const missing = plan.saveDataComplete ? Object.keys(characters).filter((c) => characters[c]?.saveData?.length) : [];
    for (const cid of new Set([...Object.keys(plan.saveData), ...missing])) {
      const saves = plan.saveData[cid] ?? [];
      const pick = characters[cid]?.saveDataPick;
      const keepPick = !pick || pick === 'manual' || pick === 'none' || saves.some((s) => s.id === pick);
      if (!keepPick) resetPicks.push(cid);
      touch(cid, { saveData: saves, ...(keepPick ? {} : { saveDataPick: null }) });
    }
    if (resetPicks.length) summary.messages.push(`Save Data no longer in the game, so the default save counts again: ${resetPicks.map((c) => plan.characterNames?.[c] ?? c).join(', ')}.`);
  }
  let partnerAssigned = 0;
  if (opts.importEquipment) {
    for (const [cid, uid] of Object.entries(plan.partnerAssignments ?? {})) {
      const pid = partnerIdByUid.get(uid);
      if (pid && characters[cid]?.partnerInstanceId !== pid) {
        touch(cid, { partnerInstanceId: pid });
        partnerAssigned++;
      }
    }
  }
  if (partnersAdded || partnersUpdated) summary.messages.push(`Partners: ${partnersAdded} added, ${partnersUpdated} updated.`);
  if (partnerAssigned) summary.messages.push(`${partnerAssigned} equipped-partner assignment(s) applied.`);
  if (summary.unequipped) summary.messages.push(`${summary.unequipped} fragment(s) you already had were unequipped because imported fragments took their slots.`);
  const record = {
    id: newId('import'),
    at: now,
    fileName: plan.fileName,
    format: plan.format,
    added: summary.added,
    updated: summary.updated,
    skipped: summary.skipped,
    errors: summary.invalid,
  };
  return {
    account: { ...account, inventory, customProfiles, loadouts, characters, partners, importHistory: [record, ...account.importHistory].slice(0, 200) },
    summary,
  };
}

