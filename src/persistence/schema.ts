import { z } from 'zod';
import { zProfile, zRarityId, zSlotId, zStatId } from '../domain/gameData/schema';
import type { AccountData, Settings } from '../domain/types';

export const ACCOUNT_SCHEMA_VERSION = 1;

declare const __APP_VERSION__: string;
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0-test';

const zIso = z.string().min(1);

export const zFragment = z.object({
  id: z.string().min(1).max(100),
  slot: zSlotId,
  setId: z.string().min(1),
  rarity: zRarityId,
  level: z.number().int().min(0).max(30),
  mainStat: z.object({ stat: zStatId, value: z.number().finite() }),
  substats: z.array(z.object({ stat: zStatId, value: z.number().finite(), rolls: z.number().int().min(1).max(10).optional() })).max(4),
  locked: z.boolean(),
  favorite: z.boolean().default(false),
  equippedBy: z.string().nullable(),
  reservedFor: z.string().nullable().default(null),
  tags: z.array(z.string().max(40)).max(30).default([]),
  notes: z.string().max(2000).default(''),
  source: z.object({ kind: z.enum(['manual', 'import', 'ocr', 'sample']), importId: z.string().optional(), at: zIso }),
  /** Stable id from a game export (e.g. hub-czn piece id); used to match re-imports exactly. */
  gameUid: z.string().max(40).optional(),
  valueCheck: z.literal('failed').optional(),
  createdAt: zIso,
  updatedAt: zIso,
});

export const zPartnerInstance = z.object({
  id: z.string().min(1).max(100),
  partnerId: z.string().min(1),
  level: z.number().int().min(1).max(60),
  ascend: z.number().int().min(0).max(5),
  limitBreak: z.number().int().min(0).max(4),
  locked: z.boolean().default(false),
  notes: z.string().max(2000).default(''),
  gameUid: z.string().max(40).optional(),
  statOverride: z
    .object({
      atk: z.number().finite().min(0).max(100000),
      def: z.number().finite().min(0).max(100000),
      hp: z.number().finite().min(0).max(100000),
      atkPct: z.number().finite().min(0).max(1000),
      defPct: z.number().finite().min(0).max(1000),
      hpPct: z.number().finite().min(0).max(1000),
    })
    .optional(),
  createdAt: zIso,
  updatedAt: zIso,
});

const zPartner = z.object({
  name: z.string().max(60).default(''),
  atk: z.number().finite().default(0),
  def: z.number().finite().default(0),
  hp: z.number().finite().default(0),
  atkPct: z.number().finite().default(0),
  defPct: z.number().finite().default(0),
  hpPct: z.number().finite().default(0),
  critRate: z.number().finite().default(0),
  critDmg: z.number().finite().default(0),
});

const zExtra = z.object({
  atkPct: z.number().finite().default(0),
  defPct: z.number().finite().default(0),
  hpPct: z.number().finite().default(0),
  atkFlat: z.number().finite().default(0),
  defFlat: z.number().finite().default(0),
  hpFlat: z.number().finite().default(0),
  critRate: z.number().finite().default(0),
  critDmg: z.number().finite().default(0),
  egoRecovery: z.number().finite().default(0),
  extraDmg: z.number().finite().default(0),
  dotDmg: z.number().finite().default(0),
  elementDmg: z.number().finite().default(0),
});

const zSaveDataRelic = z.object({ id: z.string().max(80), star: z.number().int().min(1).max(5) });

export const zCharacterState = z.object({
  characterId: z.string(),
  owned: z.boolean().default(false),
  /** When the character was first marked owned in the app (not known for older data). */
  ownedAt: z.string().nullable().default(null),
  /** Level read from the game (equipment pass), if known. */
  level: z.number().int().min(1).max(99).nullable().default(null),
  /** Ego Manifestation level, E0-E6. */
  ego: z.number().int().min(0).max(6).default(0),
  /** Promotion step 0-5 (level cap = (promotion + 1) x 10), if known (account sync). */
  promotion: z.number().int().min(0).max(5).nullable().default(null),
  /** Protos Synchronization is on for this character (account sync): level and Potentials use the stage's values when higher. */
  synchronized: z.boolean().default(false),
  favorite: z.boolean().default(false),
  /** Build locked: the optimizer never takes this character's pieces. */
  locked: z.boolean().default(false),
  baseStats: z.object({ atk: z.number().positive(), def: z.number().positive(), hp: z.number().positive(), note: z.string().optional() }).nullable().default(null),
  potentialLevels: z.record(z.string(), z.number().int().min(0).max(20)).default({}),
  partner: zPartner.default(zPartner.parse({})),
  partnerInstanceId: z.string().nullable().default(null),
  affection: z.object({ atk: z.number().default(0), def: z.number().default(0), hp: z.number().default(0) }).default({ atk: 0, def: 0, hp: 0 }),
  extra: zExtra.default(zExtra.parse({})),
  activeProfileId: z.string().nullable().default(null),
  automaticProfileId: z.string().nullable().optional(),
  /** The play style the player chose (data/game/play-styles.json); absent = the file's default, so a new default applies by itself. */
  playStyle: z.string().optional(),
  notes: z.string().max(4000).default(''),
  /** 5.0.127 Relics compare: the epiphany (1-5) picked per base card id; missing = the base card. Optional so older files load unchanged. */
  epiphanies: z.record(z.string(), z.number().int().min(0).max(5)).optional(),
  /** 5.0.133: Save Data from account sync, the relics that count before combat and hand-entered relics. Optional so older files load unchanged. */
  saveData: z.array(z.object({
    id: z.string(),
    name: z.string().max(200).default(''),
    score: z.number().finite().default(0),
    favorite: z.number().int().min(0).max(9).default(0),
    locked: z.boolean().default(false),
    relics: z.array(zSaveDataRelic).max(10).default([]),
    slots: z.array(z.number().int().min(0).max(20)).default([]),
  })).max(500).optional(),
  saveDataPick: z.string().max(80).nullable().optional(),
  manualRelics: z.array(zSaveDataRelic).max(3).optional(),
});

export const zLoadout = z.object({
  id: z.string().min(1),
  characterId: z.string(),
  name: z.string().min(1).max(80),
  slots: z.partialRecord(zSlotId, z.string()),
  origin: z.enum(['manual', 'optimizer', 'snapshot']).default('manual'),
  notes: z.string().max(2000).default(''),
  createdAt: zIso,
  updatedAt: zIso,
});

const zInventoryFilter = z.object({
  text: z.string().default(''),
  slots: z.array(zSlotId).default([]),
  sets: z.array(z.string()).default([]),
  mainStats: z.array(zStatId).default([]),
  substats: z.array(zStatId).default([]),
  rarities: z.array(zRarityId).default([]),
  minLevel: z.number().nullable().default(null),
  maxLevel: z.number().nullable().default(null),
  lock: z.enum(['any', 'locked', 'unlocked']).default('any'),
  assignment: z.enum(['any', 'equipped', 'unequipped', 'reserved']).default('any'),
  equippedBy: z.string().nullable().default(null),
  favoritesOnly: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  minRollQuality: z.number().min(0).max(100).nullable().default(null),
  // Presets saved before 1.2 may carry "minFit" (the old fit score); it is dropped on load.
  minPotential: z.number().min(0).max(100).nullable().default(null),
  maxPotential: z.number().min(0).max(100).nullable().default(null),
});

export const zSettings = z.object({
  accountSyncIdentity: z.object({ account: z.string().min(1).max(128), region: z.enum(['global', 'asia']) }).optional(),
  syncRegion: z.enum(['global', 'asia']).optional(),
  showAdvancedDetails: z.boolean().optional(),
  /** Show the Community Sources section (Game data > Sources); unset = off. */
  showCommunitySources: z.boolean().optional(),
  checkForUpdates: z.boolean().optional(),
  updateChannel: z.enum(['stable', 'beta']).optional(),
  relicChaos: z.string().max(40).optional(),
  relicCountWeakness: z.boolean().optional(),
  theme: z.enum(['dark', 'eye-saver', 'high-contrast']).default('dark'),
  zoom: z.number().min(0.5).max(2).default(1),
  critModel: z.enum(['default', 'displayedIsTotalMultiplier', 'bonusAddedToOne']).default('default'),
  setBonusStacking: z.enum(['default', 'once', 'perThreshold']).default('default'),
  confirmDestructive: z.boolean().default(true),
  /** Results kept per run. 5.0.137: the default is 50 (it was 10); see SETTINGS_DEFAULTS_VERSION. */
  defaultTopN: z.number().int().min(1).max(200).default(50),
  /** Version of the defaults this account's settings were last brought up to (parseAccount's withNewDefaults). Absent = saved before 5.0.137. */
  defaultsVersion: z.number().int().min(0).optional(),
  defaultTimeLimitSec: z.number().int().min(1).max(3600).default(30),
  inventoryView: z.enum(['grid', 'table']).default('grid'),
  recentCharacters: z.array(z.string()).max(20).default([]),
  recentProfiles: z.array(z.string()).max(20).default([]),
  filterPresets: z.array(z.object({ id: z.string(), name: z.string().max(60), filter: zInventoryFilter, dupesOnly: z.boolean().optional(), warningsOnly: z.boolean().optional(), unusedOnly: z.boolean().optional() })).max(50).default([]),
  lastManualBackupAt: z.string().nullable().default(null),
  backupReminderDays: z.number().int().min(0).max(365).default(14),
  sampleDataLoaded: z.boolean().default(false),
  /** Optimizer worker threads; 0 = automatic (CPU threads - 1, max 8). */
  optimizerThreads: z.number().int().min(0).max(32).default(0),
  /** Default optimizer goal: weighted stats, or the build profile's own goal. */
  defaultGoal: z.enum(['weighted', 'profile']).default('weighted'),
  alwaysOnTop: z.boolean().default(false),
  /** Character priority (Characters → List): first = most important. Empty = by build rank. */
  characterOrder: z.array(z.string()).default([]),
  /** Unowned characters the player moved in the priority list (they keep that place; others sit at the bottom). */
  placedCharacters: z.array(z.string()).default([]),
  /** First-use consent per in-game helper (ISO date), see ui/helperConsent.ts. */
  helperConsents: z
    .object({ reader: z.string().optional(), readerAuto: z.string().optional(), checker: z.string().optional(), equip: z.string().optional(), mark: z.string().optional(), sync: z.string().optional() })
    .default({}),
  /** Showcase class-picture framing per character (Adjust image, 2026-10-29). */
  showcaseFraming: z.record(z.string(), z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), zoom: z.number().min(1).max(6), v: z.number().int().optional() })).default({}),
  /** Teams saved per boss entry on the Teams page (domain/teams/bosses.ts); additive, so older saves load with none. */
  bossTeams: z.record(z.string(), z.array(z.object({ id: z.string(), members: z.array(z.string()).min(1).max(4), savedAt: z.string(), /** Optional preset name (Q33). */ name: z.string().max(60).optional() })).max(12)).default({}),
  /** Full-Scale Offensive and Great Rift plans by key ("fso:<season>:<half>", "rift:live"); one row of slots per boss or section (Q33). Older saves have none. */
  modePlans: z.record(z.string(), z.array(z.array(z.string().nullable()).max(6)).max(6)).default({}),
  /** Locked characters of those plans (a lock follows the character): optional so older saves load unchanged. */
  modePlanLocks: z.record(z.string(), z.array(z.string()).max(40)).optional(),
  appearance: z
    .object({
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().default(null),
      background: z.enum(['none', 'character', 'custom']).default('none'),
      backgroundCharacter: z.string().max(40).nullable().default(null),
      dim: z.number().min(0).max(95).default(72),
      blur: z.number().min(0).max(20).default(4),
      glass: z.boolean().default(true),
      zoom: z.number().min(100).max(300).default(100),
      posX: z.number().min(0).max(100).default(50),
      posY: z.number().min(0).max(100).default(20),
      autoAccent: z.boolean().default(false),
      /** the owner 2026-12-13: opacity of the see-through panels over a background picture, 60-100% (below 60 text gets hard to read). */
      panelOpacity: z.number().min(60).max(100).default(88),
    })
    .default({ accent: null, background: 'none', backgroundCharacter: null, dim: 72, blur: 4, glass: true, zoom: 100, posX: 50, posY: 20, autoAccent: false, panelOpacity: 88 }),
});

export const zImportRecord = z.object({
  id: z.string(),
  at: zIso,
  fileName: z.string(),
  format: z.string(),
  added: z.number().int(),
  updated: z.number().int(),
  skipped: z.number().int(),
  errors: z.number().int(),
});

export const zAccount = z.object({
  schemaVersion: z.literal(ACCOUNT_SCHEMA_VERSION),
  savedAt: zIso,
  appVersion: z.string(),
  inventory: z.array(zFragment),
  characters: z.record(z.string(), zCharacterState),
  partners: z.array(zPartnerInstance).default([]),
  loadouts: z.array(zLoadout).default([]),
  customProfiles: z.array(zProfile).default([]),
  optimizerConfigs: z.record(z.string(), z.unknown()).default({}),
  /** The Optimizer preset version the saved settings were reset for (see withPresetReset); absent = never. */
  optimizerPresetVersion: z.number().int().optional(),
  settings: zSettings.default(zSettings.parse({})),
  importHistory: z.array(zImportRecord).max(200).default([]),
  gameDataOverride: z.unknown().optional(),
  /** Single values corrected on the Game data page (domain/gameData/edits.ts), applied over the shipped data. */
  gameDataEdits: z.record(z.string(), z.number().finite()).optional(),
});

export type AccountDocument = AccountData & { gameDataOverride?: unknown; gameDataEdits?: Record<string, number>; optimizerPresetVersion?: number };

/**
 * Version of the settings defaults (the owner's rule: when a default changes, saved values that still hold the old default give way, values the
 * player changed stay). 1 (5.0.137): results 10 to 50. 2 (candidate 3): legacy Light becomes Paper. 3: Paper becomes Eye-saver.
 */
export const SETTINGS_DEFAULTS_VERSION = 3;

export function defaultSettings(): Settings {
  return { ...(zSettings.parse({}) as Settings), defaultsVersion: SETTINGS_DEFAULTS_VERSION };
}

/**
 * Brings saved settings up to SETTINGS_DEFAULTS_VERSION: a value equal to a retired default moves to the new default, anything else stays.
 * Settings saved before the stamp existed carry none (version 0); a document with no settings at all just gets the stamp.
 */
export function withNewDefaults(doc: Record<string, unknown>): Record<string, unknown> {
  const s = (doc.settings && typeof doc.settings === 'object' ? doc.settings : {}) as Record<string, unknown>;
  const version = typeof s.defaultsVersion === 'number' ? s.defaultsVersion : 0;
  if (version >= SETTINGS_DEFAULTS_VERSION) return doc;
  const next: Record<string, unknown> = { ...s, defaultsVersion: SETTINGS_DEFAULTS_VERSION };
  if (version < 1 && s.defaultTopN === 10) next.defaultTopN = 50;
  if (version < 2 && s.theme === 'light') next.theme = 'paper';
  if (version < 3 && next.theme === 'paper') next.theme = 'eye-saver';
  return { ...doc, settings: next };
}

export function emptyAccount(): AccountDocument {
  return {
    schemaVersion: ACCOUNT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    inventory: [],
    characters: {},
    partners: [],
    loadouts: [],
    customProfiles: [],
    optimizerConfigs: {},
    optimizerPresetVersion: OPTIMIZER_PRESET_RESET,
    settings: defaultSettings(),
    importHistory: [],
  };
}

/**
 * Schema migrations: MIGRATIONS[n] converts a version-n document into version n+1.
 * Add an entry here whenever ACCOUNT_SCHEMA_VERSION is increased. Migrations never drop
 * unknown data silently: anything they cannot convert is moved to a `_legacy` field.
 */
export const MIGRATIONS: Record<number, (doc: Record<string, unknown>) => Record<string, unknown>> = {
  // Version 0 = documents written by pre-release builds without a schemaVersion field.
  0: (doc) => ({ ...doc, schemaVersion: 1 }),
};

export interface LoadedAccount {
  account: AccountDocument;
  migratedFrom: number | null;
  issues: string[];
}

/** Goals that were removed: saved settings that used them load as Weighted stats. Score: 1.2; Balanced: 5.0.10. */
const RETIRED_GOALS = new Set(['score', 'balanced']);

/**
 * Optimizer settings reset (game round, 2026-12-05; pre-1.0, the owner: old derived settings do not matter). The guide builds are gone and the game build's
 * defaults changed (goal, weights, damage mix, play style), so every saved Optimizer setting that belongs to a built-in build is dropped once and
 * regenerates from the new defaults. A saved choice of a built-in build (active / automatic) is cleared, so the game build is the recommendation.
 * Kept untouched: inventory, characters (level, Ego, partners, Potentials, Save Data and the play style choice), partners, relics, teams, settings,
 * backups, custom build types and the Optimizer settings of custom builds (and deliberate "custom settings" with no build). Stamped by
 * `optimizerPresetVersion` (= PRESET_VERSION in domain/optimizer/prepare.ts, which a test keeps equal), so it runs once.
 */
/** 5 (1.0 candidate 3, the owner 2026-12-13): only these characters' built-in settings reset (Adelheid support; her old saved goal was DPS). */
const PRESET_RESET_5_CHARACTERS: ReadonlySet<string> = new Set(['adelheid']);
export const OPTIMIZER_PRESET_RESET = 5;
export const PRESET_RESET_NOTICE = 'Optimizer settings were reset for the new game-based builds; your custom builds and data are unchanged.';
export const PRESET_RESET_5_NOTICE = 'Adelheid is now a support: her Optimizer settings were reset to the new support goal; custom builds are unchanged.';

function withPresetReset(doc: Record<string, unknown>): { doc: Record<string, unknown>; notices: string[] } {
  const stamp = typeof doc.optimizerPresetVersion === 'number' ? doc.optimizerPresetVersion : 0;
  if (stamp >= OPTIMIZER_PRESET_RESET) return { doc, notices: [] };
  // Already past the full reset (4): only the characters listed for 5 are touched.
  const touches = (cid: string) => stamp < 4 || PRESET_RESET_5_CHARACTERS.has(cid);
  const customIds = new Set(((doc.customProfiles ?? []) as { id?: string }[]).map((p) => p?.id).filter((x): x is string => !!x));
  const isCustom = (id: unknown) => typeof id === 'string' && customIds.has(id);
  const configs = (doc.optimizerConfigs ?? {}) as Record<string, { profileId?: string | null } | null>;
  const nextConfigs = Object.fromEntries(Object.entries(configs).filter(([cid, c]) => !touches(cid) || !c || typeof c !== 'object' || c.profileId === null || c.profileId === undefined || isCustom(c.profileId)));
  const chars = (doc.characters ?? {}) as Record<string, Record<string, unknown> | null>;
  const nextChars = Object.fromEntries(
    Object.entries(chars).map(([k, c]) => {
      if (!c || typeof c !== 'object' || !touches(k)) return [k, c];
      const out = { ...c };
      if (out.activeProfileId && !isCustom(out.activeProfileId)) out.activeProfileId = null;
      if (out.automaticProfileId && !isCustom(out.automaticProfileId)) out.automaticProfileId = null;
      return [k, out];
    }),
  );
  // A custom build that was "based on" a guide build now points at that character's game build (display only).
  const nextProfiles = Array.isArray(doc.customProfiles)
    ? (doc.customProfiles as { basedOn?: string | null; characterId?: string }[]).map((p) => (stamp < 4 && p && typeof p.basedOn === 'string' && /--(prydwen|sproot|game8)/.test(p.basedOn) && p.characterId ? { ...p, basedOn: `${p.characterId}--game` } : p))
    : doc.customProfiles;
  const dropped = Object.keys(configs).length - Object.keys(nextConfigs).length;
  const cleared = Object.entries(chars).some(([k, c]) => c && (c.activeProfileId !== nextChars[k]?.activeProfileId || c.automaticProfileId !== nextChars[k]?.automaticProfileId));
  return {
    doc: { ...doc, optimizerPresetVersion: OPTIMIZER_PRESET_RESET, optimizerConfigs: nextConfigs, characters: nextChars, customProfiles: nextProfiles },
    notices: dropped > 0 || cleared ? [stamp < 4 ? PRESET_RESET_NOTICE : PRESET_RESET_5_NOTICE] : [],
  };
}

/** Removed goals: saved settings that used one load as Weighted stats (Score: 1.2; Balanced: 5.0.10). Everything else the player set stays. */
function withoutRetiredChoices(doc: Record<string, unknown>): { doc: Record<string, unknown>; notices: string[] } {
  const configs = (doc.optimizerConfigs ?? {}) as Record<string, { objective?: { kind?: string; balanced?: unknown } } | null>;
  const profiles = doc.customProfiles as { defaultObjective?: string }[] | undefined;
  const goals = new Set<string>();
  const nextConfigs = Object.fromEntries(
    Object.entries(configs).map(([k, c]) => {
      if (!c || typeof c !== 'object') return [k, c];
      const kind = c.objective?.kind;
      if (kind && RETIRED_GOALS.has(kind)) {
        goals.add(kind);
        const { balanced: _b, ...objective } = c.objective!;
        return [k, { ...c, objective: { ...objective, kind: 'weighted' } }];
      }
      return [k, c];
    }),
  );
  const nextProfiles = Array.isArray(profiles)
    ? profiles.map((p) => {
        if (p?.defaultObjective && RETIRED_GOALS.has(p.defaultObjective)) {
          goals.add(p.defaultObjective);
          return { ...p, defaultObjective: 'weighted' };
        }
        return p;
      })
    : profiles;
  if (!goals.size) return { doc, notices: [] };
  const notices: string[] = [];
  if (goals.has('balanced')) notices.push('The Balanced goal was removed; settings that used it now use Weighted stats.');
  return { doc: { ...doc, optimizerConfigs: nextConfigs, customProfiles: nextProfiles }, notices };
}

/**
 * The optimizer's per-character "Never take from" lists became character locks (5.0.25): every
 * character named in any list is locked once, and the lists are emptied.
 */
function protectedListsToLocks(doc: Record<string, unknown>): { doc: Record<string, unknown>; notices: string[] } {
  const configs = (doc.optimizerConfigs ?? {}) as Record<string, { pool?: { protectedCharacters?: string[] } } | null>;
  const ids = new Set<string>();
  for (const c of Object.values(configs)) for (const id of c?.pool?.protectedCharacters ?? []) ids.add(id);
  if (!ids.size) return { doc, notices: [] };
  const chars = { ...((doc.characters ?? {}) as Record<string, Record<string, unknown>>) };
  for (const id of ids) chars[id] = { characterId: id, ...(chars[id] ?? {}), locked: true };
  const nextConfigs = Object.fromEntries(
    Object.entries(configs).map(([k, c]) => [k, c?.pool ? { ...c, pool: { ...c.pool, protectedCharacters: [] } } : c]),
  );
  return { doc: { ...doc, characters: chars, optimizerConfigs: nextConfigs }, notices: [`"Never take from" lists became build locks: ${ids.size} character${ids.size === 1 ? ' is' : 's are'} now locked.`] };
}

/** `newer`: saved by a newer app version; that is a hard stop (an older copy must not replace it). */
export function parseAccount(raw: unknown): { ok: true; value: LoadedAccount } | { ok: false; error: string; newer?: boolean } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The file does not contain a Ghostly’s CZN Optimizer account.' };
  let doc = { ...(raw as Record<string, unknown>) };
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 0;
  const startVersion = version;
  if (version > ACCOUNT_SCHEMA_VERSION) {
    return { ok: false, error: `This data was saved by a newer version of Ghostly’s CZN Optimizer (schema ${version}). Update the app before opening it.`, newer: true };
  }
  while (version < ACCOUNT_SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return { ok: false, error: `No migration available from schema version ${version}.` };
    doc = step(doc);
    version++;
  }
  doc = withNewDefaults(doc);
  const retired = withoutRetiredChoices(doc);
  doc = retired.doc;
  const reset = withPresetReset(doc);
  doc = reset.doc;
  retired.notices.push(...reset.notices);
  const locks = protectedListsToLocks(doc);
  doc = locks.doc;
  retired.notices.push(...locks.notices);
  const parsed = zAccount.safeParse(doc);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    return { ok: false, error: `The saved data is not valid:\n${issues.join('\n')}` };
  }
  return {
    ok: true,
    value: { account: parsed.data as unknown as AccountDocument, migratedFrom: startVersion === ACCOUNT_SCHEMA_VERSION ? null : startVersion, issues: retired.notices },
  };
}

