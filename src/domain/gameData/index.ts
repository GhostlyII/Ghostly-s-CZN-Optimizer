import metaJson from '@data/game/meta.json';
import statsJson from '@data/game/stats.json';
import slotsJson from '@data/game/slots.json';
import raritiesJson from '@data/game/rarities.json';
import statTablesJson from '@data/game/stat-tables.json';
import setsJson from '@data/game/sets.json';
import charactersJson from '@data/game/characters.json';
import profilesJson from '@data/game/profiles.json';
import sourcesJson from '@data/game/sources.json';
import formulasJson from '@data/game/formulas.json';
import partnersJson from '@data/game/partners.json';
import partnerRecsJson from '@data/game/partner-recommendations.json';
import assetsJson from '@data/game/assets.json';
import statGoalsJson from '@data/game/stat-goals.json';
import partnerConditionalsJson from '@data/game/partner-conditionals.json';
import characterFocusJson from '@data/game/character-focus.json';
import teamsJson from '@data/game/teams.json';
import gameTablesJson from '@data/game/game-tables.json';
import type { Potential7 } from '../calc/kit';
import { releaseProfileNames } from './releaseNames';
import { gameFocusOf } from '../gameFocus';
import { applyGameBuildMath, type MathAddition } from '../calc/gameBuildMath';
import {
  zAssetsFile,
  zPartnerRecsFile,
  zPartnersFile,
  zCharactersFile,
  zFormulasFile,
  zMetaFile,
  zGameTablesFile,
  zProfilesFile,
  zRaritiesFile,
  zSetsFile,
  zSlotsFile,
  zSourcesFile,
  zStatsFile,
  zStatTablesFile,
  zStatGoalsFile,
  zPartnerConditionalsFile,
  zCharacterFocusFile,
  zTeamsFile,
  type GameDataOverride,
  type KitTag,
} from './schema';
import type {
  AssetManifest,
  CharacterFocus,
  TeamDef,
  TeamRoleCategory,
  TeamRoleColumn,
  PartnerConditional,
  PartnerDef,
  PartnerRecommendation,
  AttributeId,
  BuildProfile,
  CharacterDef,
  ClassId,
  Formulas,
  RarityDef,
  RarityId,
  RollRange,
  SetDef,
  SlotDef,
  SlotId,
  SourceDef,
  StatDef,
  StatGoal,
  StatId,
} from '../types';

export interface RawGameData {
  meta: unknown;
  stats: unknown;
  slots: unknown;
  rarities: unknown;
  statTables: unknown;
  sets: unknown;
  characters: unknown;
  profiles: unknown;
  sources: unknown;
  formulas: unknown;
  partners: unknown;
  partnerRecs: unknown;
  assets: unknown;
  /** Optional so older override files and tests that build RawGameData by hand still work. */
  statGoals?: unknown;
  partnerConditionals?: unknown;
  characterFocus?: unknown;
  teams?: unknown;
  gameTables?: unknown;
}

/** Partner/team recommendations retain their separate source policy. */
export const SOURCE_PRIORITY: Record<string, number> = { 'sproot-sheet': 0, 'prydwen-character-pages': 1, 'prydwen-teams': 1, 'sproot-teams': 0 };
export const sourceRank = (source: string, custom = false): number => (custom ? -1 : SOURCE_PRIORITY[source] ?? 9);
/**
 * Guide (Prydwen / Sproot) build profiles are not build types any more (game round, the owner 2026-12-05): the game decides the sets and stats,
 * the app's math the order and amounts. A guide-source profile in the data or an override is ignored, so a later data run cannot bring one back.
 */
export const GUIDE_BUILD_SOURCES: ReadonlySet<string> = new Set(['prydwen-character-pages', 'sproot-sheet']);
/** Custom profiles stay on top; the built-in (game) ones keep their order. */
const buildSourceRank = (p: BuildProfile): number => (p.custom ? -1 : 0);

type GameRecommendation = { sets: string[][]; mainStats: Record<'ideal' | 'desire' | 'imagination', StatId[]>; substats: StatId[] };
/**
 * The game's own suggestion per character (what its "Equip Recommended" button uses), as one more
 * profile after the guides' ones. The game lists a pool of acceptable stats, not an order, so every
 * listed stat gets the same weight. With Crit among its sub-stats it is a damage build, otherwise a
 * weighted one.
 */
function gameProfiles(recs: Record<string, GameRecommendation>, sets: SetDef[], subPool: Set<StatId>): BuildProfile[] {
  const pieces = Object.fromEntries(sets.map((x) => [x.id, x.pieces]));
  return Object.entries(recs).flatMap(([characterId, r]) => {
    const setOptions = r.sets
      .filter((ids) => ids.every((id) => pieces[id]))
      .map((ids, i) => {
        const used = ids.reduce((n, id) => n + pieces[id], 0);
        return { label: `In-game set ${i + 1}`, relativeScore: null, sets: ids.map((setId) => ({ setId, pieces: pieces[setId] })), flexPairs: Math.max(0, (6 - used) / 2), comment: '' };
      })
      .filter((o) => o.sets.reduce((n, x) => n + x.pieces, 0) <= 6);
    if (!setOptions.length) return [];
    // The game's list also names main-only stats (attribute damage); only sub-stats that can roll count here.
    const subs = r.substats.filter((x) => subPool.has(x));
    const crit = subs.includes('critRate') || subs.includes('critDmg');
    // The game's own focus wording decides the role (offense: damage, scaling by ATK or DEF; support; defense: a DEF vanguard). Without it, the old crit rule.
    const focus = gameFocusOf(characterId);
    const scaling = subs.includes('atkPct') || subs.includes('atkFlat') ? 'dps-atk' : 'dps-def';
    const role = focus === 'support' ? 'support' : focus === 'defense' ? 'dps-def' : focus === 'offense' ? scaling : !crit ? 'support' : scaling;
    const tier = (stats: StatId[]) => (stats.length ? { raw: stats.join(' = '), tiers: [{ stats, rel: null }] } : null);
    return [
      {
        id: `${characterId}--game`,
        characterId,
        name: 'Recommended',
        source: 'game-files',
        sourceNote: "From the game's recommendation: the sets, main stats and valid sub-stats its Equip Recommended button uses. The game lists a pool of stats, not an order; the app's math orders them for this character.",
        confidence: 'single-source',
        role,
        defaultObjective: crit ? 'damage' : 'weighted',
        setOptions,
        mainStats: { ideal: tier(r.mainStats.ideal), desire: tier(r.mainStats.desire), imagination: tier(r.mainStats.imagination) },
        substats: tier(subs),
        targets: [],
        notes: ["From the game's recommendation (Equip Recommended); the app's math orders the sub-stats."],
        damageMix: { extraAttack: 0, dot: 0, estimate: true, why: 'Not known (the character focus file gives the real mix).' },
      } satisfies BuildProfile,
    ];
  });
}

export interface GameData {
  meta: { dataVersion: string; compiledOn: string; gameState: string; confidenceLevels: Record<string, string> };
  stats: StatDef[];
  statById: Record<StatId, StatDef>;
  attributes: { id: AttributeId; name: string }[];
  classes: { id: ClassId; name: string }[];
  slots: SlotDef[];
  slotById: Record<SlotId, SlotDef>;
  slotRules: string[];
  substatPool: StatId[];
  rarities: RarityDef[];
  rarityById: Record<RarityId, RarityDef>;
  mainStatRanges: Partial<Record<StatId, Partial<Record<RarityId, [number, number]>>>>;
  substatRolls: Partial<Record<StatId, Partial<Record<RarityId, RollRange>>>>;
  sets: SetDef[];
  setById: Record<string, SetDef>;
  characters: CharacterDef[];
  characterById: Record<string, CharacterDef>;
  profiles: BuildProfile[];
  profileById: Record<string, BuildProfile>;
  profilesByCharacter: Record<string, BuildProfile[]>;
  sources: SourceDef[];
  sourceById: Record<string, SourceDef>;
  formulas: Formulas;
  partners: PartnerDef[];
  partnerById: Record<string, PartnerDef>;
  partnerByGameId: Record<number, PartnerDef>;
  partnerRecs: Record<string, PartnerRecommendation[]>;
  partnerComments: { partnerId: string; section: string | null; comment: string }[];
  assets: AssetManifest;
  /** Character-screen stat goals from the guides (stat-goals.json), by character. */
  statGoals: Record<string, StatGoal[]>;
  /** Combat-only partner crit bonuses (partner-conditionals.json), by partner. */
  partnerConditionals: Record<string, PartnerConditional[]>;
  /** Damage and set shares read off each character's deck (character-focus.json), by character. */
  characterFocus: Record<string, CharacterFocus>;
  /** Recommended teams from the guides (teams.json). */
  teams: TeamDef[];
  /** The guide's role columns per character tab (teams.json "roles"). */
  teamRoles: Record<string, TeamRoleColumn[]>;
  /** Characters that can lead a team as its main damage dealer (teams.json, app curation). */
  damageDealers: string[];
  /** First-slot priority per damage dealer: 0 active DPS only ... 3 mostly a support (teams.json). */
  mainDpsTier: Record<string, number>;
  /** Prydwen's support roles per character. */
  supportRoles: Record<string, TeamRoleCategory[]>;
  /** Sproot's unit-purpose columns per character (e.g. "Draw", "Nuke DPS"). */
  unitRoles: Record<string, string[]>;
  /** Prydwen's named synergy partners per character (character pages and reviews). */
  synergies: Record<string, string[]>;
  /** What each kit needs from teammates and gives them (Prydwen's reviews, teams.json "kits"). */
  kits: Record<string, { needs: KitTag[]; gives: KitTag[]; avoid: KitTag[] }>;
  /** Damage dealers whose teams are recommended last (teams.json "lastPriority"; Kayron, the owner 2026-10-22). */
  lastPriority: string[];
  /**
   * Supports per the guides' team roles: a support role and not a damage dealer (the owner, 2026-10-18: "keep
   * supports as supports per role/team screenshots"). They start on their guide's Support build and on
   * Weighted stats with guide priorities.
   */
  supportCharacters: string[];
  characterByGameId: Record<number, CharacterDef>;
  setByGameId: Record<number, SetDef>;
  override: { active: boolean; description?: string; dataVersion?: string };
  /** Values read from the game's own data (game-tables.json); null when the file is missing. */
  gameTables: {
    /** Main stat at +0 and gain per upgrade, by stat and rarity. */
    mainStats: Partial<Record<StatId, Partial<Record<RarityId, { base: number; perLevel: number }>>>>;
    /** Relative chance of each sub-stat being added to a piece. */
    substatWeights: Partial<Record<StatId, number>>;
    /** ATK/DEF/HP bonus at each Affinity level (index = level, 0-40). */
    affinity: number[][];
    /** Each character's Potential 7 (a bonus unlocked by reaching a stat threshold), by character. */
    potential7: Record<string, Potential7>;
    /** Total EXP to reach each level (index = level), by rarity, from the game's char_exp table. */
    levelExp: { partner: Record<string, number[]>; character: Record<string, number[]> } | null;
    /** Total friendship EXP to reach each Affinity level (index = level), from the game's friendship_level table. */
    affinityExp: number[] | null;
    /** Per character: base stats at any level and Promotion (start + level[L] + promotion[A]). */
    characterGrowth: Record<string, { start: number[]; level: number[][]; promotion: number[][] }>;
    /** Protos Synchronization stages (highest Captain level first is not assumed; sorted by stage). */
    synchro: { stage: number; captainLevel: number; level: number; potential: number }[];
    /** The Growth Guide's goal per character: sub-stat rolls in the game's valid sub-stats across the six worn pieces (18, 24 or 30). */
    growthGuide: Record<string, { validSubCount: number; validSubstats: StatId[] }>;
  } | null;
}

export const BUNDLED_RAW: RawGameData = {
  meta: metaJson,
  stats: statsJson,
  slots: slotsJson,
  rarities: raritiesJson,
  statTables: statTablesJson,
  sets: setsJson,
  characters: charactersJson,
  profiles: profilesJson,
  sources: sourcesJson,
  formulas: formulasJson,
  partners: partnersJson,
  partnerRecs: partnerRecsJson,
  assets: assetsJson,
  statGoals: statGoalsJson,
  partnerConditionals: partnerConditionalsJson,
  characterFocus: characterFocusJson,
  teams: teamsJson,
  gameTables: gameTablesJson,
};

function issues(label: string, err: { issues: { path: PropertyKey[]; message: string }[] }): string[] {
  return err.issues.slice(0, 20).map((i) => `${label}: ${i.path.map(String).join('.') || '(root)'} - ${i.message}`);
}

function mergeById<T extends { id: string }>(base: T[], extra: T[] | undefined): T[] {
  if (!extra || extra.length === 0) return base;
  const map = new Map(base.map((x) => [x.id, x] as const));
  for (const item of extra) map.set(item.id, item);
  return [...map.values()];
}

function uniqueIds(label: string, ids: string[], errors: string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) errors.push(`${label}: duplicate id "${id}"`);
    seen.add(id);
  }
}

/**
 * Parse, merge (optional override) and cross-check all game data. Never throws; returns the
 * error list. `data` is only usable when errors is empty.
 */
export function buildGameData(raw: RawGameData, override?: GameDataOverride | null): { data: GameData | null; errors: string[] } {
  const errors: string[] = [];
  const meta = zMetaFile.safeParse(raw.meta);
  const stats = zStatsFile.safeParse(raw.stats);
  const slots = zSlotsFile.safeParse(raw.slots);
  const rarities = zRaritiesFile.safeParse(raw.rarities);
  const tables = zStatTablesFile.safeParse(raw.statTables);
  const sets = zSetsFile.safeParse(raw.sets);
  const chars = zCharactersFile.safeParse(raw.characters);
  const profiles = zProfilesFile.safeParse(raw.profiles);
  const sources = zSourcesFile.safeParse(raw.sources);
  const formulas = zFormulasFile.safeParse(raw.formulas);
  const partnersFile = zPartnersFile.safeParse(raw.partners);
  const recsFile = zPartnerRecsFile.safeParse(raw.partnerRecs);
  const assetsFile = zAssetsFile.safeParse(raw.assets);
  for (const [label, r] of [
    ['partners.json', partnersFile],
    ['partner-recommendations.json', recsFile],
    ['assets.json', assetsFile],
    ['meta.json', meta],
    ['stats.json', stats],
    ['slots.json', slots],
    ['rarities.json', rarities],
    ['stat-tables.json', tables],
    ['sets.json', sets],
    ['characters.json', chars],
    ['profiles.json', profiles],
    ['sources.json', sources],
    ['formulas.json', formulas],
  ] as const) {
    if (!r.success) errors.push(...issues(label, r.error));
  }
  if (
    !meta.success ||
    !stats.success ||
    !slots.success ||
    !rarities.success ||
    !tables.success ||
    !sets.success ||
    !chars.success ||
    !profiles.success ||
    !sources.success ||
    !formulas.success ||
    !partnersFile.success ||
    !recsFile.success ||
    !assetsFile.success
  ) {
    return { data: null, errors };
  }

  const setList = mergeById(sets.data.sets as SetDef[], override?.sets as SetDef[] | undefined);
  // The game's own tables, when present: exact partner growth and passive text, and a check of the
  // characters' base stats (matching ones are marked verified by the game files).
  const gt = raw.gameTables === undefined ? null : zGameTablesFile.safeParse(raw.gameTables);
  if (gt && !gt.success) errors.push(...issues('game-tables.json', gt.error));
  const game = gt?.success ? gt.data : null;
  const charList = mergeById(chars.data.characters as CharacterDef[], override?.characters as CharacterDef[] | undefined).map((c) => {
    const g = game?.characters[c.id];
    const b = c.baseStats;
    // A character too new for the published sources (czn.gg, Prydwen): the game's own numbers.
    if (g && !b) {
      const one = (v: number[], level?: number) => ({ ...(level ? { level } : {}), atk: v[0], def: v[1], hp: v[2], sources: ['game-files'], confidence: 'single-source' as const });
      return { ...c, baseStats: one(g.level60, 60), level1Stats: c.level1Stats ?? one(g.level1) } as CharacterDef;
    }
    if (!g || !b || b.level !== 60 || b.atk !== g.level60[0] || b.def !== g.level60[1] || b.hp !== g.level60[2]) return c;
    return { ...c, baseStats: { ...b, confidence: 'verified' as const, sources: [...new Set([...b.sources, 'game-files'])] } };
  });
  const sourcedProfiles = mergeById(profiles.data.profiles as BuildProfile[], override?.profiles as BuildProfile[] | undefined).filter((p) => p.custom || !GUIDE_BUILD_SOURCES.has(p.source));
  const profileList = [...sourcedProfiles, ...gameProfiles(game?.recommendations ?? {}, setList, new Set(slots.data.substatPool as StatId[]))];
  const formulaData = { ...formulas.data, ...(override?.formulas ?? {}) } as unknown as Formulas;
  const partnerList = mergeById(partnersFile.data.partners as PartnerDef[], override?.partners as PartnerDef[] | undefined).map((p) => {
    const g = game?.partnerGrowth[p.id];
    const level = g && game!.partnerLevelTables[g.levelTable];
    const ascend = g && game!.partnerAscendTables[g.ascendTable];
    return { ...p, growth: g && level && ascend ? { start: g.start, level, ascend } : undefined, passiveText: game?.partnerPassives[p.id] };
  });
  uniqueIds('partners', partnerList.map((p) => p.id), errors);

  uniqueIds('stats', stats.data.stats.map((s) => s.id), errors);
  uniqueIds('slots', slots.data.slots.map((s) => s.id), errors);
  uniqueIds('rarities', rarities.data.rarities.map((r) => r.id), errors);
  uniqueIds('sets', setList.map((s) => s.id), errors);
  uniqueIds('characters', charList.map((c) => c.id), errors);
  uniqueIds('profiles', profileList.map((p) => p.id), errors);
  uniqueIds('sources', sources.data.sources.map((s) => s.id), errors);

  const statById = Object.fromEntries(stats.data.stats.map((s) => [s.id, s])) as Record<StatId, StatDef>;
  const slotById = Object.fromEntries(slots.data.slots.map((s) => [s.id, s])) as Record<SlotId, SlotDef>;
  const rarityById = Object.fromEntries(rarities.data.rarities.map((r) => [r.id, r])) as Record<RarityId, RarityDef>;
  const setById = Object.fromEntries(setList.map((s) => [s.id, s]));
  const characterById = Object.fromEntries(charList.map((c) => [c.id, c]));
  const sourceById = Object.fromEntries(sources.data.sources.map((s) => [s.id, s])) as Record<string, SourceDef>;
  const sourceIds = new Set(Object.keys(sourceById));

  // Every stat used anywhere must be defined.
  for (const slot of slots.data.slots) {
    for (const st of slot.mainStats) {
      if (!statById[st]) errors.push(`slots.json: slot ${slot.id} uses undefined stat ${st}`);
      for (const r of rarities.data.rarities) {
        if (!tables.data.mainStatRanges.values[st]?.[r.id]) errors.push(`stat-tables.json: missing main-stat range for ${st} (${r.id})`);
      }
    }
  }
  if (slots.data.slots.length !== 6) errors.push(`slots.json: expected 6 slots, found ${slots.data.slots.length}`);
  for (const st of slots.data.substatPool) {
    for (const r of rarities.data.rarities) {
      const roll = tables.data.substatRolls.values[st]?.[r.id];
      if (!roll) errors.push(`stat-tables.json: missing sub-stat roll range for ${st} (${r.id})`);
      else if (roll.min > roll.max) errors.push(`stat-tables.json: roll range for ${st} (${r.id}) has min > max`);
    }
  }
  for (const [st, byRarity] of Object.entries(tables.data.mainStatRanges.values)) {
    for (const [r, range] of Object.entries(byRarity ?? {})) {
      if (range && range[0] > range[1]) errors.push(`stat-tables.json: main range for ${st} (${r}) has min > max`);
    }
  }

  // Set alias collisions would make imports ambiguous.
  const aliasOwner = new Map<string, string>();
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const s of setList) {
    for (const a of [s.name, s.id, ...s.aliases]) {
      const k = norm(a);
      const owner = aliasOwner.get(k);
      if (owner && owner !== s.id) errors.push(`sets.json: alias "${a}" used by both ${owner} and ${s.id}`);
      aliasOwner.set(k, s.id);
    }
    for (const src of s.sources) if (!sourceIds.has(src)) errors.push(`sets.json: set ${s.id} cites unknown source ${src}`);
    if (s.effects.length === 0) errors.push(`sets.json: set ${s.id} has no modelled effects`);
  }

  for (const c of charList) {
    for (const src of c.sources) if (!sourceIds.has(src.source)) errors.push(`characters.json: ${c.id} cites unknown source ${src.source}`);
    if (c.baseStats) for (const src of c.baseStats.sources) if (!sourceIds.has(src)) errors.push(`characters.json: ${c.id} base stats cite unknown source ${src}`);
  }

  const profilesByCharacter: Record<string, BuildProfile[]> = {};
  const idealStats = new Set(slotById.ideal?.mainStats ?? []);
  const desireStats = new Set(slotById.desire?.mainStats ?? []);
  const imagStats = new Set(slotById.imagination?.mainStats ?? []);
  const subPool = new Set(slots.data.substatPool);
  for (const p of profileList) {
    if (!characterById[p.characterId]) errors.push(`profiles.json: ${p.id} references unknown character ${p.characterId}`);
    if (!sourceIds.has(p.source) && !p.custom) errors.push(`profiles.json: ${p.id} cites unknown source ${p.source}`);
    for (const opt of p.setOptions) {
      let pieces = opt.flexPairs * 2;
      for (const s of opt.sets) {
        if (!setById[s.setId]) errors.push(`profiles.json: ${p.id} uses unknown set ${s.setId}`);
        else if (s.pieces % setById[s.setId].pieces !== 0) errors.push(`profiles.json: ${p.id} asks for ${s.pieces} pieces of ${s.setId} (a ${setById[s.setId].pieces}-piece set)`);
        pieces += s.pieces;
      }
      if (pieces > 6) errors.push(`profiles.json: ${p.id} option "${opt.label}" needs ${pieces} pieces (max 6)`);
    }
    const checkMain = (slot: string, allowed: Set<StatId>) => {
      const pr = p.mainStats[slot as 'ideal'];
      for (const t of pr?.tiers ?? []) for (const s of t.stats) if (!allowed.has(s)) errors.push(`profiles.json: ${p.id} recommends ${s} as ${slot} main stat, which that slot cannot roll`);
    };
    checkMain('ideal', idealStats);
    checkMain('desire', desireStats);
    checkMain('imagination', imagStats);
    for (const t of p.substats?.tiers ?? []) for (const s of t.stats) if (!subPool.has(s)) errors.push(`profiles.json: ${p.id} lists ${s} as a sub-stat, which cannot roll as a sub-stat`);
    (profilesByCharacter[p.characterId] ??= []).push(p);
  }

  // Custom profiles stay on top.
  for (const list of Object.values(profilesByCharacter)) list.sort((a, b) => buildSourceRank(a) - buildSourceRank(b));
  // Built-in builds are named by what they aim for, never by source (the owner, round beta 3: no need to tell the sources apart).
  releaseProfileNames(Object.values(profilesByCharacter), (s) => statById[s]?.label ?? s);

  const partnerById = Object.fromEntries(partnerList.map((p) => [p.id, p]));
  for (const p of partnerList) for (const src of p.sources) if (!sourceIds.has(src)) errors.push(`partners.json: ${p.id} cites unknown source ${src}`);
  // Prydwen's picks first, Sproot's as the cross-check (the owner, 2026-11-20); the order inside each source is kept.
  const partnerSourceRank = (source: string) => (source === 'prydwen-character-pages' ? 0 : source === 'sproot-sheet' ? 1 : 2);
  const partnerRecs: Record<string, PartnerRecommendation[]> = Object.fromEntries(
    Object.entries(recsFile.data.byCharacter as Record<string, PartnerRecommendation[]>).map(([cid, list]) => [cid, [...list].sort((a, b) => partnerSourceRank(a.source) - partnerSourceRank(b.source))]),
  );
  for (const [cid, list] of Object.entries(partnerRecs)) {
    if (!characterById[cid]) errors.push(`partner-recommendations.json: unknown character ${cid}`);
    for (const r of list) {
      if (!partnerById[r.partnerId]) errors.push(`partner-recommendations.json: ${cid} recommends unknown partner ${r.partnerId}`);
      if (!sourceIds.has(r.source)) errors.push(`partner-recommendations.json: unknown source ${r.source}`);
    }
  }
  const assets = assetsFile.data as AssetManifest;
  const characterByGameId: Record<number, CharacterDef> = {};
  for (const [cid, a] of Object.entries(assets.characters)) if (a.gameId && characterById[cid]) characterByGameId[a.gameId] = characterById[cid];
  const setByGameId: Record<number, SetDef> = {};
  for (const [sid, a] of Object.entries(assets.sets)) if (a.gameId && setById[sid]) setByGameId[a.gameId] = setById[sid];

  const statGoals: Record<string, StatGoal[]> = {};
  if (raw.statGoals !== undefined) {
    const goalsFile = zStatGoalsFile.safeParse(raw.statGoals);
    if (!goalsFile.success) errors.push(...issues('stat-goals.json', goalsFile.error));
    else {
      if (!sourceIds.has(goalsFile.data.source)) errors.push(`stat-goals.json: unknown source ${goalsFile.data.source}`);
      for (const g of goalsFile.data.goals) {
        if (!characterById[g.characterId]) errors.push(`stat-goals.json: unknown character ${g.characterId}`);
        (statGoals[g.characterId] ??= []).push({ ...g, source: goalsFile.data.source });
      }
    }
  }

  const partnerConditionals: Record<string, PartnerConditional[]> = {};
  if (raw.partnerConditionals !== undefined) {
    const pcFile = zPartnerConditionalsFile.safeParse(raw.partnerConditionals);
    if (!pcFile.success) errors.push(...issues('partner-conditionals.json', pcFile.error));
    else {
      if (!sourceIds.has(pcFile.data.source)) errors.push(`partner-conditionals.json: unknown source ${pcFile.data.source}`);
      for (const e of pcFile.data.effects) {
        const p = partnerById[e.partnerId];
        if (!p) errors.push(`partner-conditionals.json: unknown partner ${e.partnerId}`);
        else if (!p.passive.values[e.valueKey]) errors.push(`partner-conditionals.json: ${e.partnerId} has no passive value ${e.valueKey}`);
        else (partnerConditionals[e.partnerId] ??= []).push(e);
      }
    }
  }

  const teams: TeamDef[] = [];
  const teamRoles: Record<string, TeamRoleColumn[]> = {};
  const damageDealers: string[] = [];
  const mainDpsTier: Record<string, number> = {};
  const supportRoles: Record<string, TeamRoleCategory[]> = {};
  const unitRoles: Record<string, string[]> = {};
  const synergies: Record<string, string[]> = {};
  const kits: GameData['kits'] = {};
  const lastPriority: string[] = [];
  if (raw.teams !== undefined) {
    const tf = zTeamsFile.safeParse(raw.teams);
    if (!tf.success) errors.push(...issues('teams.json', tf.error));
    else {
      tf.data.teams.forEach((t, i) => {
        const bad = t.members.filter((m) => !characterById[m]);
        if (!sourceIds.has(t.source)) errors.push(`teams.json: unknown source ${t.source}`);
        else if (bad.length) errors.push(`teams.json: team ${i} names unknown character ${bad.join(', ')}`);
        else teams.push({ id: `team:${i}`, name: t.name, tier: t.tier, rank: t.rank ?? null, ranks: t.ranks, members: t.members, source: t.source, pages: t.pages, ...(t.sourceRank !== undefined ? { sourceRank: t.sourceRank } : {}), ...(t.recommendationId ? { recommendationId: t.recommendationId } : {}), ...(t.bossId ? { bossId: t.bossId } : {}), ...(t.phase !== undefined ? { phase: t.phase } : {}), ...(t.season !== undefined ? { season: t.season } : {}) });
      });
      for (const [tab, cols] of Object.entries(tf.data.roles)) {
        const bad = [tab, ...cols.flatMap((c) => c.members)].filter((m) => !characterById[m]);
        if (bad.length) errors.push(`teams.json: roles of ${tab} name unknown character ${[...new Set(bad)].join(', ')}`);
        else teamRoles[tab] = cols;
      }
      for (const [id, tier] of Object.entries(tf.data.mainDps)) {
        if (!characterById[id]) errors.push(`teams.json: unknown damage dealer ${id}`);
        else {
          damageDealers.push(id);
          mainDpsTier[id] = tier;
        }
      }
      for (const [id, roles] of Object.entries(tf.data.supportRoles)) {
        if (!characterById[id]) errors.push(`teams.json: unknown support ${id}`);
        else supportRoles[id] = roles;
      }
      for (const [col, ids] of Object.entries(tf.data.unitRoles)) {
        for (const id of ids) {
          if (!characterById[id]) errors.push(`teams.json: unit role ${col} names unknown character ${id}`);
          else (unitRoles[id] ??= []).push(col);
        }
      }
      for (const [id, ids] of Object.entries(tf.data.synergies)) {
        const bad = [id, ...ids].filter((m) => !characterById[m]);
        if (bad.length) errors.push(`teams.json: synergies name unknown character ${bad.join(', ')}`);
        else synergies[id] = ids;
      }
      for (const id of tf.data.lastPriority) {
        if (!characterById[id]) errors.push(`teams.json: lastPriority names unknown character ${id}`);
        else lastPriority.push(id);
      }
      for (const [id, kit] of Object.entries(tf.data.kits)) {
        if (!characterById[id]) errors.push(`teams.json: kits name unknown character ${id}`);
        else kits[id] = kit;
      }
    }
  }
  const supportCharacters = Object.keys(supportRoles).filter((id) => !damageDealers.includes(id));
  // A support's Support build comes first.
  for (const cid of supportCharacters)
    profilesByCharacter[cid]?.sort((a, b) => buildSourceRank(a) - buildSourceRank(b) || Number(b.role === 'support') - Number(a.role === 'support'));

  const characterFocus: Record<string, CharacterFocus> = {};
  if (raw.characterFocus !== undefined) {
    const cfFile = zCharacterFocusFile.safeParse(raw.characterFocus);
    if (!cfFile.success) errors.push(...issues('character-focus.json', cfFile.error));
    else {
      if (!sourceIds.has(cfFile.data.source)) errors.push(`character-focus.json: unknown source ${cfFile.data.source}`);
      for (const [cid, e] of Object.entries(cfFile.data.characters)) {
        if (!characterById[cid]) errors.push(`character-focus.json: unknown character ${cid}`);
        else if (e.extraAttack + e.dot > 1 + 1e-9) errors.push(`character-focus.json: ${cid} shares add up to more than 100%`);
        else if (Math.abs(e.agony + e.fracture - e.dot) > 1e-6) errors.push(`character-focus.json: ${cid} dot is not agony + fracture`);
        else {
          for (const sid of Object.keys(e.setShares)) if (!setById[sid]) errors.push(`character-focus.json: ${cid} names unknown set ${sid}`);
          characterFocus[cid] = { extraAttack: e.extraAttack, agony: e.agony, fracture: e.fracture, dot: e.dot, setShares: e.setShares, ...(e.estimate ? { estimate: e.estimate } : {}) };
        }
      }
    }
  }

  for (const key of ['baseCritRate', 'baseCritDmg', 'baseEgoRecovery'] as const) {
    for (const src of (formulas.data[key] as { sources: string[] }).sources) if (!sourceIds.has(src)) errors.push(`formulas.json: ${key} cites unknown source ${src}`);
  }

  const data: GameData = {
    meta: meta.data,
    stats: stats.data.stats as StatDef[],
    statById,
    attributes: stats.data.attributes as GameData['attributes'],
    classes: stats.data.classes as GameData['classes'],
    slots: slots.data.slots as SlotDef[],
    slotById,
    slotRules: slots.data.rules,
    substatPool: slots.data.substatPool as StatId[],
    rarities: rarities.data.rarities as RarityDef[],
    rarityById,
    mainStatRanges: tables.data.mainStatRanges.values as GameData['mainStatRanges'],
    substatRolls: tables.data.substatRolls.values as GameData['substatRolls'],
    sets: setList,
    setById,
    characters: [...charList].sort((a, b) => a.name.localeCompare(b.name)),
    characterById,
    profiles: profileList,
    profileById: Object.fromEntries(profileList.map((p) => [p.id, p])),
    profilesByCharacter,
    sources: sources.data.sources as SourceDef[],
    sourceById,
    formulas: formulaData,
    partners: [...partnerList].sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name)),
    partnerById,
    partnerByGameId: Object.fromEntries(partnerList.map((p) => [p.gameId, p])),
    partnerRecs,
    partnerComments: recsFile.data.partnerComments,
    assets,
    statGoals,
    partnerConditionals,
    characterFocus,
    teams,
    teamRoles,
    damageDealers,
    mainDpsTier,
    supportRoles,
    unitRoles,
    synergies,
    kits,
    lastPriority,
    supportCharacters,
    characterByGameId,
    setByGameId,
    override: { active: !!override, description: override?.description, dataVersion: override?.dataVersion },
    gameTables: game ? { mainStats: game.mainStats as NonNullable<GameData['gameTables']>['mainStats'], substatWeights: game.substatWeights as Partial<Record<StatId, number>>, affinity: game.affinity, potential7: (game.potential7 ?? {}) as Record<string, Potential7>, levelExp: game.levelExp ?? null, affinityExp: game.affinityExp ?? null, characterGrowth: Object.fromEntries(Object.entries(game.characters).filter(([, c]) => c.growth).map(([id, c]) => [id, c.growth!])), synchro: game.synchro ?? [], growthGuide: Object.fromEntries(Object.entries(game.recommendations ?? {}).filter(([, r]) => r.validSubCount).map(([id, r]) => [id, { validSubCount: r.validSubCount!, validSubstats: r.substats as StatId[] }])) } : null,
  };
  // The game decides the sets and stats; the app's math orders the sub-stats (see gameBuildMath.ts).
  if (!errors.length) {
    const t0 = Date.now();
    mathAdditions.length = 0;
    mathAdditions.push(...applyGameBuildMath(data));
    mathMs = Date.now() - t0;
  }
  return { data: errors.length ? null : data, errors };
}

/** Stats the math added outside the game's list in the last load (for the tests and the round report). */
export const mathAdditions: MathAddition[] = [];
/** How long the last math pass took (ms), for the startup check. */
export let mathMs = 0;

let bundled: GameData | null = null;

/** The game data shipped with the app. Throws (fail fast) if the bundled files are invalid. */
export function bundledGameData(): GameData {
  if (bundled) return bundled;
  const { data, errors } = buildGameData(BUNDLED_RAW);
  if (!data) throw new Error(`Bundled game data is invalid:\n${errors.join('\n')}`);
  bundled = data;
  return data;
}

/** Resolve a set by id, display name or any known alias (used by importers and OCR). */
export function resolveSetId(gd: GameData, nameOrAlias: string): string | null {
  const k = nameOrAlias.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const s of gd.sets) {
    for (const a of [s.id, s.name, ...s.aliases]) {
      if (a.toLowerCase().replace(/[^a-z0-9]/g, '') === k) return s.id;
    }
  }
  return null;
}
