import relicsJson from '@data/game/relics.json';
import type { RelicObtain } from '../types';

/**
 * Exploration (Chaos) equipment, which the game files call relics (run 5, 2026-11-22; data from scripts/data-extraction/import_relics.py).
 * Three slots, five rarities, five star grades per piece. The flat stat of a piece is the star's tier value times the rarity rate, rounded:
 * Weapon gives Attack, Armor Defense, Accessory Health (confirmed on screen: Core Disassembler, Rare weapon, 1 star = Attack 25).
 * Display data only: nothing here changes a score or an optimizer result.
 */
export type RelicSlot = 'weapon' | 'armor' | 'accessory';
export type RelicRarity = 'common' | 'uncommon' | 'rare' | 'legend' | 'unique';
export type RelicStat = 'attack' | 'defense' | 'health';

export interface RelicLine {
  text: string;
  /** The game's current wording when it differs from `text` (the old wording the math reads); the screen shows it (the owner, 2026-12-01). */
  gameText?: string;
  /** "team" when the line says ally or allies (the owner's rule), else "self". */
  scope: 'team' | 'self';
  kinds: string[];
  keywords: string[];
  stats?: { stat: string; value: number }[];
  statsOnly?: boolean;
  condition?: string;
  frequency?: string;
  timing?: string;
  structuredTargets: string[];
  /** The effect sheets target an ally although the text does not say ally. */
  scopeHint?: 'team';
  nbEff?: string[];
  /** 5.0.139: the names of the cards this line creates, as written in `text`. Only for reading: fit logic and keyword tips skip them. */
  createdCards?: string[];
}

/**
 * One effect of a piece as the game's effect rows state it (5.0.127). value is the 5-star number (Damage Amount 25 = +25%; procDamage 50 = 50%;
 * xAdd 1 = X+1). condition is the game's condition id (see relicConditions.ts). approx: the number differs from the piece's text.
 */
export interface RelicEffect {
  kind: 'damageAmount' | 'shieldGain' | 'healAmount' | 'critDmg' | 'critRate' | 'atkPct' | 'defPct' | 'xAdd' | 'procDamage' | 'procShield' | 'procHeal' | 'procRecover' | 'status' | 'leech' | 'hitAdd' | 'statusBoost' | 'hpPct';
  /** kind 'status' (5.0.129): the status the piece applies (its cs id in relic-keywords.json); value = stacks. */
  status?: string;
  /** How often the line allows it ("2 per turn"). */
  frequency?: string;
  /** kind 'statusBoost' (5.0.131): stacks the text names for the boost ("3 Counter Surge") and that word. */
  stacks?: number;
  boostName?: string;
  /** kind 'status': one of several statuses at random ("3 random effects among Vulnerable, Weaken or Impair"). */
  random?: boolean;
  /** The statuses a random pick chooses from, as the text lists them (Agony, Vulnerable, Scorched). */
  randomFrom?: string[];
  /** "50% chance to ..." */
  chance?: number;
  /** kind 'hitAdd': once, on the first Attack Card (Mountain of Corpses), not on every hit. */
  once?: boolean;
  eff: string;
  value: number;
  valueType: string;
  attrs: string[];
  condition: string | null;
  target: string;
  /** Which cards the effect reaches. 5.0.128 adds limits only the text states: extraOnly ("to Extra Attacks"), min/maxCost ("Cost of 1 or less"). */
  cards?: { types: string[]; talents: string[]; egoTypes: string[]; rarity: string[]; allTarget?: boolean; extraOnly?: boolean; minCost?: number; maxCost?: number; basicOnly?: boolean };
  maxStacks?: number;
  perEnemy?: boolean;
  fromText?: boolean;
  approx?: boolean;
}

export interface RelicItem {
  id: string;
  name: string;
  slot: RelicSlot;
  rarity: RelicRarity;
  table: 'base' | 'assault' | 'disaster' | 'multi';
  source: string;
  seasons: string[];
  assaultSeasons: string[];
  ban: string[];
  tags: string[];
  assaultTags: string[];
  hammerUse: boolean;
  /** The picture's file name in public/game/relics (without extension). */
  icon: string;
  /** The game's drop tags for the piece (reward_tag). */
  rewardTag: string[];
  /** In the Sortie (assault) table: the owner says Sortie relics cannot be acquired or saved. */
  sortieOnly: boolean;
  /** In the relic(multi) table: Joint Operation pieces (eq_mp_). Like Sortie pieces they are not part of Chaos runs or Save Data. Optional for older test fixtures. */
  jointOnly?: boolean;
  /** The Chaos season (event_disaster id, e.g. disaster_s05) that lists the piece as new, or null. */
  newInSeason: string | null;
  /** 5.0.133: the Chaos worlds (chaos_01 .. chaos_10) whose collection book lists the piece; empty = General (every Chaos). Optional for older test fixtures. */
  chaosWorlds?: string[];
  obtain?: RelicObtain;
  /** The game says the effect does not stack ("(cannot stack)" in the text, or the one global-unique overlay rule). */
  noStack: boolean;
  /** Which cards an effect reaches: card type, talent and ego type (BLUE = Justice), all required together. */
  cardFilters: { eff: string; value: number | null; cardTypes: string[]; talents: string[]; egoTypes: string[] }[];
  /** Talents of the cards a "for each X card of this unit stacked" line counts (any card type). */
  stackTalents: string[];
  lines: RelicLine[];
  /** 5.0.127: the piece's effects from the game's effect rows (import_relics.py effects_of). Optional for older test fixtures. */
  effects?: RelicEffect[];
  collectionPoints: { chaos?: number[]; assault?: number[] } | null;
}

export interface RelicData {
  meta: { rip: string; items: number; bySlot: Record<RelicSlot, number>; unresolvedLines: number; note: string; slotStat: Record<RelicSlot, RelicStat>; liveSeason: string; seasonNames: Record<string, string>; chaosNames?: Record<string, string>; newestChaos?: string | null; seasonWorlds?: Record<string, string> };
  statTiers: { tier: number; levelFrom: number | null; levelTo: number | null; attack: number; defense: number; health: number }[];
  rarityRates: Record<RelicRarity, number>;
  items: RelicItem[];
  reinforce: { id: string; type: string; season: string | null; text: string; gameText?: string; scope: 'team' | 'self'; keywords: string[]; unresolved: boolean }[];
  saveData: { id: string; characterId: string; type: string; title: string; relics: { id: string; star: number | null }[] }[];
}

export const relicData = relicsJson as unknown as RelicData;

// The piece's own text decides the stack maximum the player sees ("(max 1 stack)"): the rip's cap field says 10 for Clover of the Forest and 30 for Wings of
// Freedom (text: 1 and 3), which let the stack counter go past what the game allows. Applied once at load; the extraction script is not rerun for this.
for (const item of relicData.items) {
  const stated = [...(item.lines ?? []).map((l) => `${l.gameText ?? ''} ${l.text}`).join(' ').matchAll(/max (\d+) stacks?/gi)].map((m) => Number(m[1]));
  if (stated.length === 0) continue;
  for (const e of item.effects ?? []) {
    if (e.maxStacks && !stated.includes(e.maxStacks)) {
      const n = Math.max(...stated);
      if (n > 1) e.maxStacks = n;
      else delete e.maxStacks;
    }
  }
}

export const RELIC_SLOTS: RelicSlot[] = ['weapon', 'armor', 'accessory'];
export const RELIC_RARITIES: RelicRarity[] = ['common', 'uncommon', 'rare', 'legend', 'unique'];
export const SLOT_LABEL: Record<RelicSlot, string> = { weapon: 'Weapon', armor: 'Armor', accessory: 'Accessory' };
export const RARITY_LABEL: Record<RelicRarity, string> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', legend: 'Legend', unique: 'Unique' };
export const STAT_LABEL: Record<RelicStat, string> = { attack: 'Attack', defense: 'Defense', health: 'Health' };
export const SOURCE_LABEL: Record<string, string> = {
  public: 'Public',
  'camp-public': 'Camp (public)',
  character: 'Character',
  season: 'Season',
  'season-general': 'Season (general)',
  arena: 'Arena',
  invader: 'Invader',
  nihilum: 'Nihilum',
  sekred: 'Sekred',
  diallos: 'Diallos',
  tutorial: 'Tutorial',
  story: 'Story',
  event: 'Event',
  other: 'Other',
};

/** 5.0.133 (the owner's tester): relics are filed by Chaos world, not season. The worlds in the game's order (chaos_01 The Blue Pot .. newest). */
export const CHAOS_WORLDS: string[] = Object.keys(relicData.meta.chaosNames ?? {});

/** The game's name of a Chaos world ("chaos_02" -> "Twin Star's Shadow"). */
export function chaosWorldName(id: string, data: RelicData = relicData): string {
  return data.meta.chaosNames?.[id] ?? id;
}

/** The number at the end of a Chaos world id ("chaos_10" -> 10), 0 when there is none. */
export function chaosWorldNumber(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
}

/** 5.0.136: the Chaos worlds newest first (highest number first; ties by id, descending). */
export const CHAOS_WORLDS_NEWEST_FIRST: string[] = [...CHAOS_WORLDS].sort((a, b) => chaosWorldNumber(b) - chaosWorldNumber(a) || b.localeCompare(a));

/**
 * 5.0.136 (the owner): a "General" relic is one that is not tied to one Chaos world and is not a Sortie piece, so it can turn up in just about
 * any Chaos run. The five tutorial pieces and the story pieces (eq_story_, lore text only) are left out: they cannot be found in a Chaos run or are never suggested.
 */
export function isGeneralRelic(item: RelicItem): boolean {
  return !item.sortieOnly && !item.jointOnly && isRelicListed(item) && hasNoWorldTie(item);
}

/** 5.0.144 (the owner: "General = accessible in just about any Chaos"): a piece that drops in EVERY Chaos world of the data (e.g. sold by the shop every world uses) counts as General, like one no world lists. */
export function coversEveryChaosWorld(item: RelicItem, worlds: string[] = CHAOS_WORLDS): boolean {
  const own = item.chaosWorlds ?? [];
  return worlds.length > 0 && worlds.every((w) => own.includes(w));
}

/** No Chaos world lists the piece, or every Chaos world does: it is not tied to one world. */
function hasNoWorldTie(item: RelicItem): boolean {
  return !(item.chaosWorlds ?? []).length || coversEveryChaosWorld(item);
}

/** 5.0.139: a story piece (eq_story_ ids, e.g. Core of Chimework) has only lore text and no effects: it is listed on the Relics page but never suggested. */
export function isStoryRelic(item: RelicItem): boolean {
  return item.source === 'story' || item.id.startsWith('eq_story_');
}

/** Prologue gear with a Chaos acquisition route also appears in the catalog. */
export function isRelicListed(item: RelicItem): boolean {
  const prologueOnly = item.rewardTag?.includes('prologue') && !item.obtain?.worlds.length;
  return item.source !== 'tutorial' && !item.id.startsWith('eq_tut_') &&
    !item.rewardTag?.includes('tutorial') && !prologueOnly && !isStoryRelic(item);
}

/** An unassigned world alone is not evidence of a drop. Keep these items browsable. */
export function hasUnknownChaosSource(item: RelicItem): boolean {
  const o = item.obtain;
  return isGeneralRelic(item) && !item.chaosWorlds?.length &&
    !o?.worlds.length && !o?.encounterTypes.length && !o?.delangShop && !o?.monsterDrops.length;
}

/** The Chaos browser's three scopes: all listed pieces, General, or a world's own pieces. */
export function relicInChaosWorld(item: RelicItem, world: string): boolean {
  if (!isRelicListed(item) || item.sortieOnly || item.jointOnly) return false;
  if (world === 'all') return true;
  const general = isGeneralRelic(item);
  return world === 'general' ? general : !general && (item.chaosWorlds ?? []).includes(world);
}

/**
 * The ONE world label (round 3b), for the card's Slot · World line and the popup badge: Joint Operation / Sortie first, then "General" (an every-world piece stays General
 * whichever world is picked), Tutorial / Story, then the picked world when the piece lists it, else its own first world newest first with "+N" for the rest
 * (so a saved piece outside the picked world shows its own world, never the picked one).
 */
export function relicSourceBadge(item: RelicItem, world: string | 'all' = 'all', data: RelicData = relicData): { text: string; title: string } {
  if (item.jointOnly) return { text: 'Joint Operation', title: 'Joint Operation equipment: used in Joint Operation only' };
  if (item.sortieOnly) return { text: 'Sortie', title: 'Sortie equipment: used in Sortie only' };
  if (hasUnknownChaosSource(item)) return { text: 'World unknown', title: 'No confirmed way to obtain this relic in Chaos' };
  if (isGeneralRelic(item)) return { text: 'General', title: 'General: not tied to one Chaos world' };
  if (item.source === 'tutorial') return { text: 'Tutorial', title: 'Tutorial piece: not found in Chaos runs' };
  if (isStoryRelic(item)) return { text: 'Story', title: 'Story piece: lore text only, never suggested' };
  const worlds = [...(item.chaosWorlds ?? [])].sort((a, b) => chaosWorldNumber(b) - chaosWorldNumber(a) || b.localeCompare(a));
  const title = `Found in: ${worlds.map((w) => chaosWorldName(w, data)).join(', ')}`;
  if (world && world !== 'all' && worlds.includes(world)) return { text: chaosWorldName(world, data), title };
  const first = worlds[0];
  return { text: first ? chaosWorldName(first, data) + (worlds.length > 1 ? ` +${worlds.length - 1}` : '') : 'Sortie', title: worlds.length ? title : 'Sortie equipment: used in Sortie only' };
}

/** The newest Chaos world (the live season's world): its new pieces are "New to Chaos". */
export const NEWEST_CHAOS: string | null = relicData.meta.newestChaos ?? null;

/** What a piece is filed under: its Chaos worlds' names, "General" when no world lists it, "Sortie" for Sortie pieces. */
export function relicCategoryLabels(item: RelicItem, data: RelicData = relicData): string[] {
  if (item.sortieOnly) return ['Sortie'];
  if (item.jointOnly) return ['Joint Operation'];
  const worlds = item.chaosWorlds ?? [];
  return worlds.length && !coversEveryChaosWorld(item) ? worlds.map((w) => chaosWorldName(w, data)) : ['General'];
}

/** The flat stat of one piece at one star grade: tier value x rarity rate, rounded. `exact` is false when the product ends in .5 (how the game rounds those is not confirmed). */
export function relicBaseStat(slot: RelicSlot, rarity: RelicRarity, star: number, data: RelicData = relicData): { stat: RelicStat; value: number; exact: boolean } {
  const tier = data.statTiers.find((t) => t.tier === star);
  const stat = data.meta.slotStat[slot];
  if (!tier) return { stat, value: 0, exact: false };
  const raw = tier[stat] * data.rarityRates[rarity];
  const half = Math.abs(raw - Math.floor(raw) - 0.5) < 1e-9;
  return { stat, value: Math.round(raw), exact: !half };
}

/** The five star values of a piece, 1 to 5 stars. */
export function relicStatsByStar(slot: RelicSlot, rarity: RelicRarity, data: RelicData = relicData): { stat: RelicStat; value: number; exact: boolean }[] {
  return [1, 2, 3, 4, 5].map((star) => relicBaseStat(slot, rarity, star, data));
}

/** The live Chaos season id from the data (the newest event_disaster row), e.g. "disaster_s05". */
export const LIVE_SEASON = relicData.meta.liveSeason;

/** The heading word for the newest world's pieces: "New to Chaos" (5.0.133, replaces "New in Season N"). */
export const NEW_TO_CHAOS = 'New in latest world';

/** "Celestial Bulwark", the newest world's name, or "the newest Chaos" when the data has none. */
export function newestChaosName(data: RelicData = relicData): string {
  const id = data.meta.newestChaos;
  return id ? chaosWorldName(id, data) : 'the newest Chaos';
}

/** A star grade as the game shows it, out of 5: 3 -> "3/5". */
export function starLabel(star: number): string {
  return `${star}/5`;
}

export interface RelicFilter {
  /** Only pieces the live (or given) Chaos season lists as new. */
  newInSeason?: string | null;
  /** Drop Sortie-only pieces (they cannot be acquired or saved). */
  hideSortie?: boolean;
  /** Only Sortie pieces (the opposite of hideSortie). */
  onlySortie?: boolean;
  /** Drop Joint Operation pieces. */
  hideJoint?: boolean;
  /** Only Joint Operation pieces. */
  onlyJoint?: boolean;
  slot?: RelicSlot | null;
  rarity?: RelicRarity | null;
  source?: string | null;
  /** A Chaos world id (chaos_01 ..), or "general" for pieces no world lists. Sortie pieces never match a world. */
  world?: string | null;
  scope?: 'team' | 'self' | null;
  kind?: string | null;
  text?: string;
  hideFlavor?: boolean;
  /** Search everything (2026-12-12, the owner): when the text has words, every other filter is paused so any piece can be found, whatever its slot, rarity, world or section. */
  searchPausesFilters?: boolean;
}

/** True when `text` searches (non-blank) and the filter asks for filters to pause while it does. */
export function relicSearchPauses(f: Pick<RelicFilter, 'text' | 'searchPausesFilters'>): boolean {
  return !!f.searchPausesFilters && !!(f.text ?? '').trim();
}

/**
 * The rip's text has no player-facing name for the encounter types (checked 2026-12-12: no text id names NORMAL or VIDEO), so a plain NORMAL encounter is "Encounters",
 * a VIDEO route is shown as "Fusion Mode" (the owner, round 3b), and story routes are not listed. Any other type is still an encounter: "Encounters", never the raw tag.
 */
const ENCOUNTER_UNLISTED = new Set(['STORY', 'EVENT_STORY']);
export function encounterWords(types: readonly string[]): string[] {
  const out: string[] = [];
  if (types.some((t) => t !== 'VIDEO' && !ENCOUNTER_UNLISTED.has(t))) out.push('Encounters');
  // Round 3b: a VIDEO route is the Fusion Mode source (the raw token stays internal).
  if (types.includes('VIDEO')) out.push('Fusion Mode');
  return out;
}

/** Without a world filter, include drops whose exact Chaos world is unverified. */
export function monstersFor(item: RelicItem, world: string | null): string[] {
  return (world === null ? item.obtain?.monsterDrops : item.obtain?.monsterDropsByWorld?.[world]) ?? [];
}

/** "How to obtain" in plain words: where a piece is available and which monsters drop it. Story routes are not listed; empty parts are empty arrays. */
export function relicObtainWords(item: RelicItem, data: RelicData = relicData): { available: string[]; drops: string[] } {
  const o = item.obtain;
  if (!o) return { available: [], drops: [] };
  const available = [
    ...encounterWords(o.encounterTypes),
    ...(o.delangShop ? ['Delang Shop'] : []),
    ...[...o.worlds].sort((a, b) => chaosWorldNumber(a) - chaosWorldNumber(b) || a.localeCompare(b)).map((w) => chaosWorldName(w, data)),
  ];
  return { available, drops: [...monstersFor(item, null)] };
}

export function filterRelics(items: RelicItem[], f: RelicFilter): RelicItem[] {
  const qs = relicSearchTerms(f.text ?? '');
  const pause = relicSearchPauses(f);
  const matchesText = (item: RelicItem) => !qs.length || qs.some((word) =>
    item.name.toLowerCase().includes(word) || item.lines.some((line) =>
      line.text.toLowerCase().includes(word) || (line.gameText ?? '').toLowerCase().includes(word) ||
      line.keywords.some((keyword) => keyword.includes(word))) ||
    (item.obtain?.monsterDrops ?? []).some((monster) => monster.toLowerCase().includes(word)));
  return items.filter((it) => {
    if (!isRelicListed(it)) return false;
    if (f.hideSortie && it.sortieOnly) return false;
    if (f.onlySortie && !it.sortieOnly) return false;
    if (f.hideJoint && it.jointOnly) return false;
    if (f.onlyJoint && !it.jointOnly) return false;
    if (pause) return matchesText(it);
    if (f.newInSeason && it.newInSeason !== f.newInSeason) return false;
    if (f.slot && it.slot !== f.slot) return false;
    if (f.rarity && it.rarity !== f.rarity) return false;
    if (f.source && it.source !== f.source) return false;
    if (f.world && !relicInChaosWorld(it, f.world)) return false;
    if (f.scope && !it.lines.some((l) => l.scope === f.scope)) return false;
    if (f.kind && !it.lines.some((l) => l.kinds.includes(f.kind!))) return false;
    if (f.hideFlavor && it.lines.every((l) => l.kinds.includes('flavor'))) return false;
    return matchesText(it);
  });
}

/** Short forms players type, mapped to the words the game text uses (Q12). */
const SEARCH_SYNONYMS: Record<string, string[]> = {
  crit: ['critical'],
  dmg: ['damage'],
  atk: ['attack'],
  def: ['defense', 'defence'],
  hp: ['health'],
  cd: ['cooldown'],
  res: ['resist', 'resistance'],
};
export function relicSearchTerms(q: string): string[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  const words = t.split(/\s+/);
  if (words.length === 1) return [t, ...(SEARCH_SYNONYMS[t] ?? [])];
  return [t, words.map((w) => SEARCH_SYNONYMS[w]?.[0] ?? w).join(' ')].filter((v, i, a) => a.indexOf(v) === i);
}

export function relicSources(data: RelicData = relicData): string[] {
  return [...new Set(data.items.map((i) => i.source))].sort();
}

export function relicKinds(data: RelicData = relicData): string[] {
  return [...new Set(data.items.flatMap((i) => i.lines.flatMap((l) => l.kinds)))].sort();
}

/** Relic display order (round 4): slot (Weapon, Armor, Accessory), then rarity (unique, legend, rare, uncommon, common), then name A to Z. Returns a new array. */
export function sortRelics<T extends Pick<RelicItem, 'slot' | 'rarity' | 'name'>>(items: readonly T[]): T[] {
  const rank = (r: RelicRarity) => RELIC_RARITIES.length - RELIC_RARITIES.indexOf(r);
  return [...items].sort((a, b) => RELIC_SLOTS.indexOf(a.slot) - RELIC_SLOTS.indexOf(b.slot) || rank(a.rarity) - rank(b.rarity) || a.name.localeCompare(b.name));
}
