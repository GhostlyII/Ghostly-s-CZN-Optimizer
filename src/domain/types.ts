// Core domain types shared by the calculator, optimizer, persistence and UI.

export const STAT_IDS = [
  'atkFlat',
  'atkPct',
  'defFlat',
  'defPct',
  'hpFlat',
  'hpPct',
  'critRate',
  'critDmg',
  'egoRecovery',
  'extraDmg',
  'dotDmg',
  'passionDmg',
  'orderDmg',
  'justiceDmg',
  'voidDmg',
  'instinctDmg',
] as const;
export type StatId = (typeof STAT_IDS)[number];

export const SLOT_IDS = ['shock', 'suppression', 'denial', 'ideal', 'desire', 'imagination'] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export const RARITY_IDS = ['uncommon', 'rare', 'legendary'] as const;
export type RarityId = (typeof RARITY_IDS)[number];

export const ATTRIBUTE_IDS = ['passion', 'order', 'justice', 'void', 'instinct'] as const;
export type AttributeId = (typeof ATTRIBUTE_IDS)[number];

export const CLASS_IDS = ['striker', 'vanguard', 'ranger', 'hunter', 'controller', 'psionic'] as const;
export type ClassId = (typeof CLASS_IDS)[number];

/** Stats shown on the character screen (after all formulas). */
export const FINAL_STAT_IDS = [
  'atk',
  'def',
  'hp',
  'critRate',
  'critDmg',
  'egoRecovery',
  'extraDmg',
  'dotDmg',
  'passionDmg',
  'orderDmg',
  'justiceDmg',
  'voidDmg',
  'instinctDmg',
] as const;
export type FinalStatId = (typeof FINAL_STAT_IDS)[number];

export type Confidence = 'verified' | 'single-source' | 'community-opinion' | 'estimate' | 'unverified';

// ------------------------------------------------------------------------------------------
// Game data (read-only, loaded from data/game/*.json)
// ------------------------------------------------------------------------------------------

export interface StatDef {
  id: StatId;
  label: string;
  longLabel: string;
  percent: boolean;
  decimals: number;
  group: string;
  attribute?: AttributeId;
}

export interface SlotDef {
  id: SlotId;
  numeral: string;
  name: string;
  mainStats: StatId[];
  fixedMainStat: boolean;
}

export interface RarityDef {
  id: RarityId;
  name: string;
  color: string;
  maxLevel: number;
  startingSubstats: number;
  maxSubstats: number;
  substatUpgrades: number;
}

export interface RollRange {
  min: number;
  max: number;
  step: number;
}

export type SetEffect =
  | { kind: 'stat'; stat: StatId; value: number }
  | {
      kind: 'conditionalStat';
      stat: StatId;
      value: number;
      condition: string;
      defaultUptime: number;
      appliesTo?: 'dot' | 'extraAttack';
      /** Only for cards of this attribute (e.g. Justice); other characters get no benefit. */
      attribute?: AttributeId;
    }
  | {
      kind: 'damageAmount';
      value: number;
      condition: string;
      defaultUptime: number;
      scope?: 'team';
      appliesTo?: 'extraAttack' | 'dot';
      /** Only for cards of this attribute (e.g. Justice); other characters get no benefit. */
      attribute?: AttributeId;
    };

export interface SetDef {
  id: string;
  name: string;
  aliases: string[];
  pieces: 2 | 4;
  effectText: string;
  effects: SetEffect[];
  farmedIn: string | null;
  sources: string[];
  confidence: Confidence;
  note?: string;
}

export interface PotentialDef {
  rank: string;
  name: string;
  description: string;
  stat?: { stat: StatId; perLevel: number; max: number; levels: number };
  /** Set when the node was inferred rather than seen (the reason). */
  inferred?: string;
}

export interface ArchiveStatBlock {
  atk: number;
  def: number;
  hp: number;
  critRate: number;
  critDmg: number;
}

export interface CharacterDef {
  id: string;
  name: string;
  rarity: 4 | 5;
  class: ClassId;
  attribute: AttributeId;
  faction: string | null;
  status: 'released';
  released?: string | null;
  baseStats: { level: number; hp: number; def: number; atk: number; sources: string[]; confidence: Confidence } | null;
  level1Stats?: { atk: number; def: number; hp: number; sources: string[]; confidence: Confidence };
  /** In-game Combatant Archive: Lv 1 and the "Max Growth Preview" (Lv 62, includes Potential stat nodes). */
  archiveStats?: { level1: ArchiveStatBlock; max: ArchiveStatBlock & { level: number }; sources: string[]; confidence: Confidence };
  potentials: PotentialDef[];
  egoManifest: { rank: string; name: string; description: string }[];
  sources: { source: string; url?: string; archived?: string; pageUpdated?: string | null; buildUpdate?: string | null; tab?: string }[];
  dataGaps?: string[];
}

export type Relation = '>' | '>=' | '>>' | '>>>' | null;

export interface PriorityTier {
  stats: StatId[];
  rel: Relation;
}

export interface Priority {
  raw: string;
  tiers: PriorityTier[];
}

export interface SetOption {
  label: string;
  relativeScore: number | null;
  sets: { setId: string; pieces: number }[];
  flexPairs: number;
  comment: string;
}

/** A character-screen stat goal stated in a guide (data/game/stat-goals.json). */
export interface StatGoal {
  characterId: string;
  stat: FinalStatId;
  min: number;
  /** 'on': enabled as an Optimizer target by default; 'off': listed but conditional in the guide. */
  default: 'on' | 'off';
  /** The guide's wording (not shipped since 2026-10-23). */
  quote?: string;
  /** The game's own Potential text or how the value was checked. */
  note?: string;
  source: string;
}

export interface TargetDef {
  stat: FinalStatId;
  min?: number;
  max?: number;
  note: string;
}

export type ProfileRole = 'dps-atk' | 'dps-def' | 'support';
export type ObjectiveKind = 'damage' | 'weighted' | 'shield' | 'hp';

export interface BuildProfile {
  id: string;
  characterId: string;
  name: string;
  source: string;
  sourceUrl?: string;
  sourceNote?: string;
  confidence: Confidence;
  role: ProfileRole;
  defaultObjective: ObjectiveKind;
  /** Game builds: the goal a Support play style gives this build - Shield / Heal when the kit has one, else the weighted Stat order (set when the data loads). */
  supportGoal?: 'shield' | 'weighted';
  setOptions: SetOption[];
  mainStats: Partial<Record<'ideal' | 'desire' | 'imagination', Priority | null>>;
  substats: Priority | null;
  /** Game builds: the sub-stat order per play style (the math orders the stats for each style's mix and goal); `substats` is the default style's (review fix 8). */
  substatsByStyle?: Record<string, Priority>;
  targets: TargetDef[];
  notes: string[];
  damageMix: { extraAttack: number; dot: number; estimate: boolean; why: string };
  /** Present on user-made profiles. */
  custom?: boolean;
  basedOn?: string | null;
  updatedAt?: string;
}

/** Partner card (game data). Values per limit break are indexed E0..E4. */
export interface PartnerDef {
  id: string;
  gameId: number;
  name: string;
  rarity: 3 | 4 | 5;
  class: ClassId;
  /** Level-scaled flat stats at level 60 (null = not published). */
  levelStatsL60: { atk: number; def: number; hp: number } | null;
  /** Flat stats added regardless of level. */
  fixedStats: { atk: number; def: number; hp: number };
  /** Ascension gives HP only (+6 per step) instead of ATK/DEF +1 and HP +5. */
  ascendHpOnly: boolean;
  /** Passive values by limit break; null = not known yet. */
  passive: { name: string; template: string; values: Record<string, (number | null)[]> };
  /** Unconditional % stats the calculator applies (indexed by limit break; null = not known yet). */
  statBonuses: { stat: 'atkPct' | 'defPct' | 'hpPct'; byLimitBreak: (number | null)[] }[];
  ego: { name: string; cost: number; description: string | null };
  portrait: string;
  sources: string[];
  confidence: Confidence;
  notes?: string;
  /** From the game's own tables (game-tables.json): card ATK/DEF/HP = start + level[level] + ascend[ascension]. */
  growth?: { start: number[]; level: number[][]; ascend: number[][] };
  /** The passive in the game's wording, one text per Ego level E0-E4 (game-tables.json). */
  passiveText?: string[];
}

/** A partner passive effect that is a plain combat-only crit bonus (data/game/partner-conditionals.json). */
export interface PartnerConditional {
  partnerId: string;
  /** Key of the value in the partner's passive (`passive.values`). */
  valueKey: string;
  stat: 'critRate' | 'critDmg';
  /** The value counts this many times (an effect that stacks, at full stacks). */
  stacks: number;
  /** Assumed share of the time it is active (0-1); changeable in the Optimizer. */
  defaultUptime: number;
  condition: string;
}

export type TeamRoleCategory = 'draw' | 'buff' | 'ap' | 'shield' | 'heal' | 'dps' | 'subdps' | 'other';

/** One role column on a guide's character tab (Sproot's "Draw", "Buff/Debuff", ...). */
export interface TeamRoleColumn {
  label: string;
  category: TeamRoleCategory;
  members: string[];
}

/** A recommended team from a guide (data/game/teams.json). */
export interface TeamDef {
  id: string;
  /** The guide's team name (null when the guide gives none, as on Sproot's sheet). */
  name: string | null;
  /** The guide's team tier, e.g. "T0.5" (lower is better); null when the guide gives none. */
  tier: string | null;
  /** Position on the guide's character tab (0 = top, the guide's first pick); null when it has none. */
  rank: number | null;
  /** Position on each guide tab it appears on. */
  ranks?: Record<string, number>;
  members: string[];
  source: string;
  /** Character pages the team appeared on. */
  pages: string[];
  /** 0 = the game's own boss recommendation, 1 = a community alternative (teams.json, game round 2026-12-05). */
  sourceRank?: number;
  /** Game teams only: the game's recommendation id (joins bosses.json recommendedTeams[].id), the boss, the phase and the season. */
  recommendationId?: string;
  bossId?: string;
  phase?: number;
  season?: number;
}

/**
 * A character's damage shares and conditional set shares, read off their deck (data/game/character-focus.json,
 * from the Vribbels CZN Optimizer defaults). Shares are 0-1; dot = agony + fracture.
 */
export interface CharacterFocus {
  extraAttack: number;
  agony: number;
  fracture: number;
  dot: number;
  /** Share of the character's damage each conditional set's effect applies to, by set id. */
  setShares: Record<string, number>;
  /** Set when the shares are not Vribbels' but this app's estimate: the saved explanation (review 5.0.98 F4). */
  estimate?: string;
}

export interface PartnerRecommendation {
  partnerId: string;
  source: string;
  kind: 'signature' | 'class-standard' | 'ranked';
  rank?: number;
  ego?: number;
  note: string;
}

export interface AssetManifest {
  /** portrait: 104 px chibi face; wide: 480x248 bust on transparent background. */
  /** portrait: 104 px face; wide: bust for cards; full: class art close-up (showcase); class: whole class picture, native size (backgrounds); standing: full-body standing art; collapse/collapse2: the two Collapse poses. */
  characters: Record<string, { gameId: number | null; portrait: string | null; wide?: string | null; full?: string | null; class?: string | null; standing?: string | null; collapse?: string | null; collapse2?: string | null }>;
  sets: Record<string, { gameId: number | null; icon: string | null; pieces: Partial<Record<SlotId, string>> }>;
  /** banner: 184x96 partner list picture. */
  partners: Record<string, { gameId: number; portrait: string | null; wide?: string | null; banner?: string | null; standing?: string | null }>;
  attributes: Partial<Record<AttributeId, string | null>>;
  /** Class icons by class id (white glyphs). */
  classes: Record<string, string>;
  /** Rank badges by grade: f, e, d, c, b, a, s, ss, sss. */
  ranks: Record<string, string>;
  missing: { characters: string[]; sets: string[]; setPieces: string[]; partners: string[] };
}

export interface SourceDef {
  id: string;
  name: string;
  url: string;
  type: string;
  retrieved: string;
  archived?: string;
  pageUpdated?: string;
  method?: string;
  notes?: string;
}

export interface Formulas {
  baseCritRate: { value: number; note: string; confidence: Confidence };
  baseCritDmg: { value: number; note: string; confidence: Confidence };
  baseEgoRecovery: { value: number; note: string; confidence: Confidence };
  statFormula: { text: string; partnerFlatScaledByMemoryPct: boolean; partnerFlatScaledByMemoryPctNote: string; confidence: Confidence };
  rounding: { mode: 'none'; note: string };
  damage: {
    atkCoefficient: number;
    defBased: { atkCoefficient: number; defCoefficient: number };
    critModel: CritModel;
    critModelNote: string;
    elementalAdvantage: number;
    vulnerable: number;
    weakness: number;
    confidence: Confidence;
  };
  shieldHeal: { coefficient: number; additionalDefEfficiency: number; text: string; confidence: Confidence };
  setBonusStacking: { mode: SetStacking; note: string; confidence: Confidence };
}

export type CritModel = 'displayedIsTotalMultiplier' | 'bonusAddedToOne';
export type SetStacking = 'once' | 'perThreshold';

// ------------------------------------------------------------------------------------------
// Account data (the player's own data, persisted)
// ------------------------------------------------------------------------------------------

export interface Substat {
  stat: StatId;
  value: number;
  /** Optional roll count the player entered (otherwise inferred when possible). */
  rolls?: number;
}

export interface Fragment {
  id: string;
  /** Set when the values did not pass the game's roll check on import or read: "Values look wrong - check this piece". Cleared when the player edits the piece to valid values. */
  valueCheck?: 'failed';
  slot: SlotId;
  setId: string;
  rarity: RarityId;
  level: number;
  mainStat: { stat: StatId; value: number };
  substats: Substat[];
  locked: boolean;
  favorite: boolean;
  equippedBy: string | null;
  reservedFor: string | null;
  tags: string[];
  notes: string;
  source: { kind: 'manual' | 'import' | 'ocr' | 'sample'; importId?: string; at: string };
  gameUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerStats {
  name: string;
  atk: number;
  def: number;
  hp: number;
  atkPct: number;
  defPct: number;
  hpPct: number;
  critRate: number;
  critDmg: number;
}

/** Flat and % bonuses the calculator cannot know about (meals, events, Save Data equipment...). */
export interface ExtraBonuses {
  atkPct: number;
  defPct: number;
  hpPct: number;
  atkFlat: number;
  defFlat: number;
  hpFlat: number;
  critRate: number;
  critDmg: number;
  egoRecovery: number;
  extraDmg: number;
  dotDmg: number;
  elementDmg: number;
}

export interface CharacterState {
  characterId: string;
  owned: boolean;
  ownedAt: string | null;
  level: number | null;
  /** Ego Manifestation level, E0-E6. */
  ego: number;
  /** Promotion step 0-5, if known. */
  promotion: number | null;
  /** Protos Synchronization is on. */
  synchronized: boolean;
  favorite: boolean;
  /** Build locked: the optimizer never takes this character's pieces. */
  locked: boolean;
  /** Player-entered base stats; null = use the game-data level-60 values. */
  baseStats: { atk: number; def: number; hp: number; note?: string } | null;
  /** Level chosen for each stat-granting potential, keyed by potential rank ("5", "6"). */
  potentialLevels: Record<string, number>;
  /** Manual partner stats, used only while no partner from the collection is equipped. */
  partner: PartnerStats;
  /** Equipped partner (an owned partner instance id), or null. */
  partnerInstanceId: string | null;
  affection: { atk: number; def: number; hp: number };
  extra: ExtraBonuses;
  /** Explicit user selection; Optimize roster must not replace it. */
  activeProfileId: string | null;
  /** Last applied roster choice; unlike activeProfileId, this is not a user-pinned recommendation. */
  automaticProfileId?: string | null;
  /** The play style the player chose (see playStyles.ts); absent = the default. */
  playStyle?: string;
  notes: string;
  /** 5.0.127 Relics compare: the epiphany (1-5) picked per base card id; missing = the base card. */
  epiphanies?: Record<string, number>;
  /** 5.0.133: the character's Save Data from account sync (relics per save). Replaced on every sync that carries Save Data. */
  saveData?: SaveDataEntry[];
  /**
   * 5.0.133: which relics count before combat (stat goals, optimizer): a Save Data id, 'manual' for manualRelics, 'none' for
   * no relics; missing = the default (the save with favorite mark 1 first, then 2, then 3, then no mark, higher score first within a mark; else the manual relics).
   */
  saveDataPick?: string | null;
  /** 5.0.133: relics entered by hand in the Optimizer (no sync), one per slot. */
  manualRelics?: SaveDataRelic[];
}

/** One relic in a Save Data: the piece id (relics.json) and its star grade (1-5). */
export interface SaveDataRelic {
  id: string;
  star: number;
}

/** One Save Data from account sync (5.0.133). */
export interface SaveDataEntry {
  id: string;
  name: string;
  /** The game's score of the save (its point value). */
  score: number;
  /** The favourite mark set in the game (bookmark_slot): 0 = none, 1-3. */
  favorite: number;
  locked: boolean;
  relics: SaveDataRelic[];
  /** The character's Save Data slots (1-4) that hold this save. */
  slots: number[];
}

/** A partner card the player owns. */
export interface PartnerInstance {
  id: string;
  partnerId: string;
  level: number;
  /** Ascension step 0-5 (max level = (ascend + 1) x 10). */
  ascend: number;
  /** Limit break / Ego level 0-4 (E0-E4). */
  limitBreak: number;
  locked: boolean;
  notes: string;
  /** Stable id from an imported game export, when known. */
  gameUid?: string;
  /** The card's stats as the player read them in the game; replaces the values from game data everywhere. */
  statOverride?: PartnerStatOverride;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerStatOverride {
  atk: number;
  def: number;
  hp: number;
  atkPct: number;
  defPct: number;
  hpPct: number;
}

export interface Loadout {
  id: string;
  characterId: string;
  name: string;
  slots: Partial<Record<SlotId, string>>;
  origin: 'manual' | 'optimizer' | 'snapshot';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FilterPreset {
  id: string;
  name: string;
  filter: InventoryFilter;
  /** The three switches beside the filter (More menu); absent in presets saved before they were stored. */
  dupesOnly?: boolean;
  warningsOnly?: boolean;
  unusedOnly?: boolean;
}

export interface InventoryFilter {
  text: string;
  slots: SlotId[];
  sets: string[];
  mainStats: StatId[];
  substats: StatId[];
  rarities: RarityId[];
  minLevel: number | null;
  maxLevel: number | null;
  lock: 'any' | 'locked' | 'unlocked';
  assignment: 'any' | 'equipped' | 'unequipped' | 'reserved';
  equippedBy: string | null;
  favoritesOnly: boolean;
  tags: string[];
  /** Minimum equipment roll quality (0-100). */
  minRollQuality: number | null;
  /** Minimum average potential (0-100) for the characters chosen in "Potential for". */
  minPotential: number | null;
  /** Maximum best-case potential (0-100): pieces that can never get better than this. */
  maxPotential: number | null;
}

export interface Appearance {
  /** Accent colour as #rrggbb; null = the theme's own. */
  accent: string | null;
  /** Background picture behind the pages. */
  background: 'none' | 'character' | 'custom';
  /** The character whose full art is the background (background 'character'). */
  backgroundCharacter: string | null;
  /** How much the page colour covers the picture, 0-95 (%). */
  dim: number;
  /** Blur of the picture in px, 0-20. */
  blur: number;
  /** Panels let the picture show through a little. */
  glass: boolean;
  /** Picture zoom in % (100 = fills the window), and which point stays in view (0-100 % across / down). */
  zoom: number;
  posX: number;
  posY: number;
  /** The accent colour follows the picture's main colour. */
  autoAccent: boolean;
  /** See-through panel opacity over a background picture, 60-100 (default 88). */
  panelOpacity?: number;
}

export interface Settings {
  accountSyncIdentity?: { account: string; region: 'global' | 'asia' };
  /** The game server Sync from game listens for (5.0.135): chosen by the player before Restart as administrator or Start sync, never assumed. */
  syncRegion?: 'global' | 'asia';
  /** Expert-only details shown (5.0.135); unset = not stamped yet (see ui/advanced.ts). */
  showAdvancedDetails?: boolean;
  /** Show the Community Sources section (Game data > Sources); unset = off (game round, 2026-12-05). */
  showCommunitySources?: boolean;
  /** Check for a newer version when the desktop app starts (at most once a day); unset = on. */
  checkForUpdates?: boolean;
  /** Update channel (Settings > About): 'stable' = full releases only, 'beta' = betas too. Unset = Stable, except a beta build starts on Beta. */
  updateChannel?: 'stable' | 'beta';
  /** Chaos world the relic suggestions use (5.0.136): unset or 'newest' = the newest world (follows a new world automatically), 'all', or a Chaos world id. */
  relicChaos?: string;
  /** 5.0.138: the suggested relics count Weakness-Attack-only parts in the ranking (default off: they depend on the enemy). */
  relicCountWeakness?: boolean;
  theme: 'dark' | 'eye-saver' | 'high-contrast';
  /** Window zoom factor (1 = 100%). */
  zoom: number;
  /** Optimizer worker threads; 0 = automatic. */
  optimizerThreads: number;
  /** Default optimizer goal for new searches: weighted stats (default) or the build profile's own goal. */
  defaultGoal: 'weighted' | 'profile';
  /** Keep the app window above other windows (including a borderless-fullscreen game). */
  alwaysOnTop: boolean;
  /** Character priority, first = most important (Characters → List; empty = by build rank). */
  characterOrder: string[];
  /** Unowned characters the player moved in the priority list (see priorityOrder). */
  placedCharacters: string[];
  /** First-use consent per in-game helper (ISO date), see ui/helperConsent.ts. */
  helperConsents: Partial<Record<'reader' | 'readerAuto' | 'checker' | 'equip' | 'mark' | 'sync', string>>;
  /** Look of the app: accent colour and an optional background picture. */
  appearance: Appearance;
  /** Showcase class-picture framing per character (Adjust image, the owner 2026-10-29); missing = default. */
  showcaseFraming: Record<string, { x: number; y: number; zoom: number; v?: number }>;
  /** Teams saved per boss entry on the Teams page (domain/teams/bosses.ts); older saves have none. */
  bossTeams?: Record<string, { id: string; members: string[]; savedAt: string; name?: string }[]>;
  /** Full-Scale Offensive and Great Rift plans (Q33); older saves have none. */
  modePlans?: Record<string, (string | null)[][]>;
  /** Locked characters of those plans (ids; a lock follows the character); optional, older saves have none. */
  modePlanLocks?: Record<string, string[]>;
  critModel: CritModel | 'default';
  setBonusStacking: SetStacking | 'default';
  confirmDestructive: boolean;
  defaultTopN: number;
  /** Version of the settings defaults these values were brought up to (persistence/schema.ts withNewDefaults); absent = saved before 5.0.137. */
  defaultsVersion?: number;
  defaultTimeLimitSec: number;
  inventoryView: 'grid' | 'table';
  recentCharacters: string[];
  recentProfiles: string[];
  filterPresets: FilterPreset[];
  lastManualBackupAt: string | null;
  backupReminderDays: number;
  sampleDataLoaded: boolean;
}

export interface ImportRecord {
  id: string;
  at: string;
  fileName: string;
  format: string;
  added: number;
  updated: number;
  skipped: number;
  errors: number;
}

export interface AccountData {
  schemaVersion: number;
  savedAt: string;
  appVersion: string;
  inventory: Fragment[];
  characters: Record<string, CharacterState>;
  partners: PartnerInstance[];
  loadouts: Loadout[];
  customProfiles: BuildProfile[];
  optimizerConfigs: Record<string, unknown>;
  settings: Settings;
  importHistory: ImportRecord[];
}

/** Acquisition routes documented by the relic importer. Empty lists leave a route unconfirmed. */
export interface RelicObtain {
  /** Unique rewards that compete for a single drop in a Chaos run. */
  exclusiveDropGroup?: string;
  encounterTypes: string[];
  delangShop: boolean;
  /** Chaos world IDs where this relic is available. */
  worlds: string[];
  /** Named monsters associated with a matching battle reward pool. */
  monsterDrops: string[];
  /** Battle drops with a verified route in the named Chaos world. Older data may omit this field. */
  monsterDropsByWorld?: Record<string, string[]>;
}
