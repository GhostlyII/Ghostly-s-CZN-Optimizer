import type { CharacterState, SaveDataEntry, SaveDataRelic, StatId } from '../types';
import { relicBaseStat, relicData, type RelicData, type RelicEffect, type RelicItem } from './relics';

/**
 * Save Data relics before combat (5.0.133, the owner's tester, 2026-11-29): the game checks stat thresholds such as Potential 7 against
 * base stats + Memory Fragments + the Save Data's relics, applied before combat but not shown on the character screen.
 *
 * What counts: each relic's flat stat at its star grade (Weapon Attack, Armor Defense, Accessory Health; the same tier x rarity
 * value the Relics page shows) and every stat effect without a condition (5.0.134, the owner: "if there's no condition for an effect,
 * then it's applied precombat"), e.g. "+15% Defense" or Verdant Shackles' "+12% Attack, +12% Defense". Effects with a condition,
 * a per-turn limit or stacks, or only for some cards ("+50% Critical Damage to Bind Attack Cards") are not counted. Effect values do not change
 * with the star grade in the game data (s1..s5 rows are identical), only the flat stat does.
 */

/** The game's always-on passive stat rows (counted as they are); other effect types also need plain stat text. */
const PASSIVE_EFFS = new Set(['NB_STAT_UP_OWNER', 'NB_STAT_UP_TEAM', 'HP_MAX_UP_PCT']);

/** The words a relic's text uses for each counted stat. */
const STAT_WORD: Partial<Record<string, RegExp>> = {
  atkPct: /\battack\b/i,
  defPct: /\bdefense\b/i,
  hpPct: /\b(hp|health)\b/i,
  critRate: /critical chance/i,
  critDmg: /critical damage/i,
};
/** Condition wording in a relic's text ("When attacking ...", "against targets owning Shield", "On odd turns"). */
const CONDITION_WORDS = /\b(when|whenever|against|if|on|after|before|while|during|each|per|for every|until|at the start|upon)\b/i;

/**
 * True when the piece's text states the effect as a plain stat: a line the importer marks as a stat line, naming that stat, with
 * no condition wording. Some effects have no condition id in the game data although their text sets one (Proof of Love's +50%
 * Critical Chance "when attacking a target that has already acted"); those do not count.
 */
function statedPlainly(item: RelicItem, kind: string): boolean {
  const word = STAT_WORD[kind];
  return !!word && item.lines.some((l) => l.kinds.includes('stat') && word.test(l.text) && !CONDITION_WORDS.test(l.text));
}

/** True when an effect reaches only some cards (a card type, talent, attribute, rarity, cost or Extra / Basic limit). */
function cardLimited(e: { cards?: { types: string[]; talents: string[]; egoTypes: string[]; rarity: string[]; extraOnly?: boolean; minCost?: number; maxCost?: number; basicOnly?: boolean } }): boolean {
  const c = e.cards;
  if (!c) return false;
  return !!(c.types.length || c.talents.length || c.egoTypes.length || c.rarity.length || c.extraOnly || c.basicOnly || c.minCost !== undefined || c.maxCost !== undefined);
}
const EFFECT_STAT: Partial<Record<string, StatId>> = { atkPct: 'atkPct', defPct: 'defPct', hpPct: 'hpPct', critRate: 'critRate', critDmg: 'critDmg' };

/**
 * 5.0.141: the one rule for "this effect counts before combat" (relicStats and relicCombat.ts share it, so a line is never counted twice):
 * a stat effect with no condition, frequency, stacks, per-enemy count, chance, card limit or condition wording in the text.
 */
export function countsBeforeCombat(item: RelicItem, e: RelicEffect): boolean {
  return !!EFFECT_STAT[e.kind] && e.condition === null && !e.frequency && !e.maxStacks && !e.perEnemy && !e.chance && !e.once && !cardLimited(e) && (PASSIVE_EFFS.has(e.eff) || statedPlainly(item, e.kind));
}
const FLAT_STAT: Record<'attack' | 'defense' | 'health', StatId> = { attack: 'atkFlat', defense: 'defFlat', health: 'hpFlat' };

export type RelicStats = Partial<Record<StatId, number>>;

/** One counted part, for the breakdown: "Core Disassembler 5/5: +74 Attack". */
export interface RelicStatPart {
  relicId: string;
  name: string;
  star: number;
  stat: StatId;
  value: number;
}

export interface PreCombatRelics {
  /** Where the relics come from: a synced save, the hand-entered relics, or none. */
  source: 'save' | 'manual' | 'none';
  /** The save the relics come from (source 'save'). */
  save: SaveDataEntry | null;
  /** True when no pick was made and the save / manual set is the default choice. */
  isDefault: boolean;
  relics: SaveDataRelic[];
  stats: RelicStats;
  parts: RelicStatPart[];
}

const NONE: PreCombatRelics = { source: 'none', save: null, isDefault: true, relics: [], stats: {}, parts: [] };

/**
 * Saves in the order the picker lists them: favorite mark 1 first, then 2, then 3, then saves with no mark; the higher score first within a mark
 * (the owner, 2026-12-11: "1 > 2 > 3, that makes more sense to me"; before this the highest mark number came first).
 */
export function sortSaves(saves: SaveDataEntry[]): SaveDataEntry[] {
  const markRank = (m: number) => (m > 0 ? m : Number.MAX_SAFE_INTEGER);
  return [...saves].sort((a, b) => markRank(a.favorite) - markRank(b.favorite) || b.score - a.score || a.id.localeCompare(b.id));
}

/** The stats one set of relics adds before combat. Unknown relic ids add nothing. */
export function relicStats(relics: SaveDataRelic[], data: RelicData = relicData): { stats: RelicStats; parts: RelicStatPart[] } {
  const stats: RelicStats = {};
  const parts: RelicStatPart[] = [];
  const add = (item: RelicItem, star: number, stat: StatId, value: number) => {
    if (!value) return;
    stats[stat] = (stats[stat] ?? 0) + value;
    parts.push({ relicId: item.id, name: item.name, star, stat, value });
  };
  for (const r of relics) {
    const item = data.items.find((i) => i.id === r.id);
    if (!item) continue;
    const star = Math.max(1, Math.min(5, Math.round(r.star)));
    const flat = relicBaseStat(item.slot, item.rarity, star, data);
    add(item, star, FLAT_STAT[flat.stat], flat.value);
    for (const e of item.effects ?? []) {
      const stat = EFFECT_STAT[e.kind];
      if (stat && countsBeforeCombat(item, e)) add(item, star, stat, e.value);
    }
  }
  return { stats, parts };
}

/**
 * The relics that count before combat for a character: the picked save ('manual' = hand-entered, 'none' = no relics), else the
 * save with the lowest favorite mark number (1 first) then the higher score, else the hand-entered relics.
 */
export function preCombatRelics(state: Pick<CharacterState, 'saveData' | 'saveDataPick' | 'manualRelics'> | undefined, data: RelicData = relicData): PreCombatRelics {
  if (!state) return NONE;
  const saves = state.saveData ?? [];
  const manual = (state.manualRelics ?? []).filter((r) => r.id);
  const pick = state.saveDataPick ?? null;
  const fromManual = (isDefault: boolean): PreCombatRelics => ({ source: 'manual', save: null, isDefault, relics: manual, ...relicStats(manual, data) });
  const fromSave = (save: SaveDataEntry, isDefault: boolean): PreCombatRelics => ({ source: 'save', save, isDefault, relics: save.relics, ...relicStats(save.relics, data) });
  if (pick === 'none') return { ...NONE, isDefault: false };
  if (pick === 'manual') return manual.length ? fromManual(false) : { ...NONE, isDefault: false };
  const picked = pick ? saves.find((s) => s.id === pick) : undefined;
  if (picked) return fromSave(picked, false);
  const best = sortSaves(saves)[0];
  if (best) return fromSave(best, true);
  return manual.length ? fromManual(true) : NONE;
}

/** "Main (66,100)" or "Save 3 (66,100)" for a picker / label. */
export function saveLabel(save: SaveDataEntry, index?: number): string {
  const name = save.name.trim() || (index !== undefined ? `Save ${index + 1}` : 'Save Data');
  return `${name} (${save.score.toLocaleString('en-US')})`;
}
