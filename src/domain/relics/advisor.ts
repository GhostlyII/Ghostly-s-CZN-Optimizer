import { styleGoalRole, styleRelicRole } from '../playStyles';
import { RELIC_SLOTS, relicData, LIVE_SEASON, CHAOS_WORLDS, NEWEST_CHAOS, chaosWorldName, chaosWorldNumber, hasUnknownChaosSource, isGeneralRelic, isRelicListed, type RelicItem, type RelicLine, type RelicRarity, type RelicSlot } from './relics';
import { allCharacterPlay, characterPlay, TALENT_LABEL, type CharacterPlay, type PlayCard } from './characterPlay';
import { supportValues, type SupportValues } from './supportValue';
import { MIN_USAGE_PLAYERS, relicUsage, type RelicUsage } from './topUsage';
import { ATTRIBUTE_NAME, NOT_IN_ESTIMATE, buildKey, damageSentence, enemyDependent, epiphanyOnlyText, fixedDamage, gainText, ifStacksText, kitGain, num, weakCondition, genericCritRate, plainReason, PLAIN_STAT_KINDS, statLineGain, type AdvisorBuilds, type AdvisorBuildInput, type KitGain } from './kitGain';
import { cardLabel, kitAbilities, kitOf, type KitCard } from './kit';
import { damagingFocusCards, saveDataFocus } from './saveDataFocus';
import { statusInfo } from './relicKeywords';
import { relicLineState } from './relicCombat';
import { shownText } from '../gameText';
import { lineSentence, lineWords } from './lineWords';
import { costPhrase, limitedEffects, limitWords, meetsExtraLimit, noCardsText, type CardLimit } from './cardLimits';
import { qualifies } from './damageEstimate';
import { checkCondition, KIT_CONDITIONS, TIMING_IDS } from './relicConditions';

/**
 * Relic advisor v1 (2026-11-22): which relics fit a combatant, with the reason, and alternatives. 5.0.136 (the owner): the pool is the chosen Chaos world
 * (default: the newest) plus the General pieces (not tied to one Chaos world), or all Chaos worlds plus General; one pool, best piece wins.
 * Rules R1-R9 are in the vault note "CZN - Relic Advisor Rules Proposal 2026-11-22". Display only: nothing here changes a score,
 * a grade, a search result or a saved build, and no damage number is produced.
 */
/**
 * 5.0.139: 'if' ("Fits if met") = the piece helps when a condition is met (a weakness, an enemy's state, being attacked, once per turn);
 * 'utility' = it gives something that is not damage (a status, AP, a card) and adds nothing to a damage dealer's damage.
 */
export type Fit = 'fits' | 'partial' | 'if' | 'unknown' | 'utility' | 'no' | 'team';
export type RuleId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'role' | 'cost' | 'none';
/** The build's role (the owner, 2026-11-22): relic picks follow the character's build recommendation. */
export type RelicRole = 'support' | 'dps';

export interface AdvisorCharacter {
  id: string;
  name: string;
  attribute: string;
  cards: PlayCard[];
  relicTags: string[];
  /** The build's role: from the active (or first recommended) build profile; guessed from the game's stats only when there is no profile. */
  role: RelicRole;
  roleSource: 'build' | 'guess';
  /** role === 'support' (kept for callers). */
  isSupport: boolean;
  /** The game's recommended sub-stat ids (atkPct, critRate, ...). Empty when unknown. */
  validStats: string[];
  /** 5.0.138: the character's own build stats (In combat finals, per relic slot) when pieces are equipped; absent or null = the generic build. */
  build?: AdvisorBuilds | null;
  /** The epiphany the player chose per base card (account data); a card limit is checked against the chosen version. */
  epiphanies?: Record<string, number>;
  /** 5.0.138 (1.5): the shared "Count Weakness Attacks" switch: Weakness-Attack-only parts count fully in the ranking. Default off. */
  countWeakness?: boolean;
}

export interface LineVerdict {
  text: string;
  fit: Fit;
  rule: RuleId;
  reason: string;
  /** 1.6: the reason is a Save Data theme match (the game's Save Data names this kind of play for the character). */
  themed?: boolean;
  /** 5.0.139: a "Fits if met" line: the words of its condition. */
  condition?: string;
  /** 5.0.139: an always-on stat line that adds nothing to the damage: the stats it raises ("Max HP"), for the "does not use" reason. */
  noDamageStat?: string;
  /** 5.0.141: the plain no-fit sentence ("Anika is an ATK-scaling DPS, so this relic's +8% Max HP doesn't add to Anika's damage."). */
  noDamageReason?: string;
  /** The reason is the real reason a survival-only line is a no for a damage dealer (it stays in the Why line). */
  keeps?: boolean;
  /** The full card list behind a short reason (its hover title). */
  title?: string;
}

/** 5.0.139 (1.5): how a "Fits if met" piece compares with the slot's pick when its condition is met (rounded as shown). */
export interface IfCompare {
  /** The slot's regular pick, or null when the slot has none. */
  pickName: string | null;
  pickGain: number | null;
  ifGain: number;
  better: boolean;
}

export interface RelicVerdict {
  item: RelicItem;
  fit: Fit;
  /** What fixed the rank: 2 = attribute or talent match (R1, R2), 1 = stat or keyword match (R3, R4), 0 = nothing. */
  basis: 0 | 1 | 2;
  /** 1.6: the deciding line's reason is a Save Data theme match (breaks ties after the basis). */
  themed?: boolean;
  lines: LineVerdict[];
  /** The hover title of the first reason (the full list of cards a short reason counts), when it has one. */
  reasonTitle?: string;
  /** Why this piece fits (or not), one sentence per deciding line. */
  reasons: string[];
  /** 5.0.127: the kit-aware gain (same math as the Relics compare panel, on the character's build, else a generic build); orders pieces of the same fit. */
  gain?: KitGain;
  /** 5.0.127: the gain as one sentence for the panel ("Estimated +4.2% on Card hit (generic build)."), or null. */
  estimate?: string | null;
  /** 1.7: set on a fallback pick (the slot has no regular pick): 'indirect' = helps damage indirectly, 'survival' = keeps the wearer standing. */
  fallback?: 'indirect' | 'survival';
  /** 1.7: the chip text ("Utility pick", support: "Fallback") and the one-line reason, set with `fallback`. */
  fallbackChip?: string;
  fallbackNote?: string;
  /** 5.0.139: for 'if', the condition(s) in the game's words; for 'utility', what the piece gives. */
  conditions?: string[];
  /**
   * 5.0.139: a damage dealer's piece the hit estimate has no number for: 'own' = damage of its own (Fixed Damage, Mark ...), 'debuff' = makes enemies
   * take more damage (Vulnerable), 'reach' = it reaches only a card the estimate does not use. Never a regular pick; 'own' / 'debuff' pieces can be a 1.7 fallback.
   */
  noEstimate?: 'own' | 'debuff' | 'reach';
  /** 5.0.139: for `noEstimate: 'own'`, the effect in words ("60% Fixed Damage when an Attack Card of this unit is used"), for the fallback note. */
  ownEffect?: string;
  /** 5.0.139 (F4): for `noEstimate: 'own'` with a plain Fixed Damage number: the amount (from the estimate), its share of one Hit of the named card. */
  ownFixed?: { amount: number; percent: number; card: string };
  /** 5.0.139: set on a per-slot copy made by adviseRelics (never on a cached verdict). */
  ifCompare?: IfCompare;
  /** 5.0.139 (1.6): set on an alternative's per-slot copy when the slot's pick adds more (rounded as shown): "{pick} adds more (+y% vs +x%)". */
  vsPick?: {
    pickName: string;
    /** Both numbers are at the PEAK (conditions met, stacks at max, PEAK_AP): percent of the compared average hit. */
    pickGain: number;
    gain: number;
    /** Absolute damage (average hit with the piece minus without) at the peak, when both estimates know the hit. */
    pickDamage?: number;
    damage?: number;
    /** The card the pick's number is measured on. */
    card?: string;
    /** The card the alternative's number is measured on. */
    altCard?: string;
    /** Both numbers are measured on the same card (only then is a "per <card> hit" damage comparison shown). */
    sameCard: boolean;
    /** Both pieces' kit numbers, for the pop-over's "Show the math". */
    pickKit: KitGain;
  };
  /** A drawback written on the piece (never subtracted from the rank). */
  costs: string[];
  /** What the game data cannot confirm for this piece. */
  unconfirmed: string[];
  /** The effect does not stack with a second copy (the game says so). */
  noStack: boolean;
  /** 1.0 (the owner, 2026-12-10): what a support's piece gives the team (supportValue.ts): team damage first, then AP / draw, then team survival. Only set for a support. */
  team?: SupportValues;
  /** the owner, 2026-12-10: how many of the top-ranked players of this character wear the piece (counts only; shown only with enough players; never overrides the math). */
  usage?: RelicUsage;
}

export interface SlotAdvice {
  slot: RelicSlot;
  /** The best piece for the slot, or null when nothing fits ("no good fit in the pool"). */
  pick: RelicVerdict | null;
  /** The rest of the slot's pool, best first (alternatives), each with its reason. */
  alternatives: RelicVerdict[];
  /**
   * 5.0.139 (1.5, F3): a damage dealer's "Fits if met" pieces with an if-met gain above 0 (rounded as shown), best first, at most 3. With a regular pick
   * that has an estimate: only pieces that beat it (`ifCompare.better`). Otherwise (no pick, a fallback, a pick with no estimate): all of them, compared
   * only when the pick has a number on the same scale (a fallback that is itself an "if" piece); else `ifCompare.pickGain` is null.
   * Copies carrying `ifCompare`; never the pick and never in `alternatives`.
   */
  situational: RelicVerdict[];
  noGoodFit: boolean;
  /** 5.0.140: set only by "All Chaos worlds": the one Chaos world whose pool (plus General) these suggestions come from. */
  world?: string;
  /** 1.7: the pool's pieces that do not stack and that another combatant already has (`taken`), for the panel's "already has" boxes. */
  held: RelicVerdict[];
  /** 5.0.143: the pick is the owner's in-game pick (IN_GAME_PICKS), not the estimate's best; this is the estimate's own best gain (for the "All Chaos worlds" choice). */
  estimateGain?: number;
}

/**
 * 5.0.143 (the owner, 2026-12-02): picks the owner confirmed as best in slot in the game, which outrank the estimate while the piece is in the pool (so only in its
 * Chaos world; elsewhere the estimate's pick stands). Key "<character>|<slot>". Dahlia: the kit stacks Bind Attack cards (Blooming Energy), so
 * +50% Crit DMG on Bind Attack Cards beats Second Method and Criticism of Discord in Chaos 10; the per-hit estimate does not see that stacking.
 */
const IN_GAME_PICKS: Record<string, { relic: string; note: string }> = {
  'dahlia|weapon': { relic: 'eq_g05_002', note: "Best in slot in the game this season: Dahlia's kit stacks Bind Attack Cards, which this relic reaches. The per-hit estimate above does not count that stacking, so it ranks other pieces higher." },
  // the owner 2026-12-11: Rossweisse's Flicker Blade (Unbound) is played with most of her AP (about 9-10), where Heart of the Jewel's extra X is worth only about
  // +10%, and her Bind cards (Sword Tassel) stack toward the 30% cap on nearly every crit. The estimate uses generic stats (PEAK_AP, 50% Crit Chance), so other pieces can rank higher.
  // 12 of the 20 ranked players wear Overloaded Power Engine and none wear Heart of the Jewel.
  'rossweisse|accessory': { relic: 'eq_ds05_007', note: "In-game pick: Overloaded Power Engine. The estimate here uses generic stats (50% Crit Chance, 200% Crit DMG), where other pieces can rank higher; with Rossweisse's own high Crit Chance and 10 Bind stacks, Overloaded Power Engine adds the most (open Compare to check with your build)." },
};

/** Is this piece the owner's in-game pick (IN_GAME_PICKS) for the character's slot? */
export const isInGamePick = (characterId: string, slot: RelicSlot, itemId: string): boolean => IN_GAME_PICKS[`${characterId}|${slot}`]?.relic === itemId;

const EGO_OF_ATTRIBUTE: Record<string, string> = { justice: 'BLUE', passion: 'RED', order: 'GREEN', instinct: 'ORANGE', void: 'PURPLE' };
const EGO_NAME: Record<string, string> = { BLUE: 'Justice', RED: 'Passion', GREEN: 'Order', ORANGE: 'Instinct', PURPLE: 'Void' };
/** 5.0.139: fits > partial > if > unknown > utility > team > no. */
export const FIT_RANK: Record<Fit, number> = { fits: 6, partial: 5, if: 4, unknown: 3, utility: 2, team: 1, no: 0 };
const RARITY_RANK: Record<RelicRarity, number> = { unique: 4, legend: 3, rare: 2, uncommon: 1, common: 0 };
const STAT_OF_RELIC_STAT: Record<string, string> = { atkPct: 'atkPct', defPct: 'defPct', hpPct: 'hpPct', critRate: 'critRate', critDmg: 'critDmg' };
const STAT_NAME: Record<string, string> = { atkPct: 'Attack', defPct: 'Defense', hpPct: 'Health', critRate: 'Crit Chance', critDmg: 'Crit DMG', damageAmount: 'Damage Amount' };
const CARD_TYPE_NAME: Record<string, string> = { CARD_ATK: 'Attack', CARD_SKILL: 'Skill', CARD_POWER: 'Power' };

const talentName = (t: string) => TALENT_LABEL[t] ?? t.replace(/^TALENT_/, '').toLowerCase().replace(/^./, (ch) => ch.toUpperCase());
const typeName = (t: string) => CARD_TYPE_NAME[t] ?? t;
const names = (cards: PlayCard[]) => [...new Set(cards.map((k) => k.name))].join(', ');

/**
 * Phase 1b: the kinds of play the game's Save Data names for a character ("Extra Attack", "Morale Gain", "Draw and AP"), and the relic wording
 * each one reads on. Used for the reason only; the dps ranking stays estimate-first.
 */
const THEME_LINES: [theme: RegExp, line: RegExp][] = [
  [/Extra Attack/i, /Extra Attack/i],
  [/Morale/i, /Morale/i],
  [/Vulnerable/i, /Vulnerable/i],
  [/Hit Count/i, /Hit Count|extra hit|\+\d+ hit/i],
  [/Draw/i, /\bdraw/i],
  // AP: only lines that give AP (gain, recover, +N AP); a line that needs or spends AP ("When using 5 or more AP") is not an AP-play line.
  [/\bAP\b/, /\b(gain|recover|restore|generate|increase|add|get)\b[^.,]{0,30}\b(AP|Action Points?)\b|\+\d+\s*(AP|Action Points?)\b/i],
  [/Heal/i, /\bHeal/i],
  [/Counterattack/i, /Counterattack/i],
  [/Retain/i, /Retain/i],
  [/Weakness Attack/i, /Weakness/i],
  [/Defense/i, /Shield|Defense|Damage Reduction|\bDEF\b/i],
  [/Basic Attack/i, /Basic (Attack )?Cards?/i],
];
/** The Save Data theme of the character that this line is about, or null. */
function themeFor(text: string, c: AdvisorCharacter): string | null {
  const themes = saveDataFocus(c.id).themes;
  for (const [t, l] of THEME_LINES) {
    if (!l.test(text)) continue;
    const hit = themes.find((x) => t.test(x));
    if (hit) return hit;
  }
  return null;
}
const themeReason = (c: AdvisorCharacter, theme: string) => `Fits ${c.name}'s ${theme} play (the game's Save Data themes).`;
/** 1.6: the Heal / Defense theme of the character that a survival line reads on, or null (a support's survival lines count only with such a theme). */
function survivalThemeFor(text: string, c: AdvisorCharacter): string | null {
  const themes = saveDataFocus(c.id).themes;
  for (const [t, l] of THEME_LINES) {
    if (!/Heal|Defense/i.test(t.source) || !l.test(text)) continue;
    const hit = themes.find((x) => t.test(x));
    if (hit) return hit;
  }
  return null;
}
/** 1.6: keywords of survival play. the owner 2026-11-30: one card that gives Shield / Heal is not a play style, so these never count as a card match. */
const SURVIVAL_WORD = /shield|heal|recover|reduction|barrier|protect/i;

/** R5: the effect depends on the enemy (a weakness, a shield on the enemy), not on the combatant's kit. */
/** A drawback written on the piece, for example "Decrease max HP by 10%". */
/** 5.0.139: only a line that lowers the wearer's own numbers; "Decrease Cost of all Monster Cards" or "Decrease Damage Taken" is not a drawback. */
const isCost = (l: RelicLine) => /^Decrease\b/i.test(l.text) && /\b(max hp|health|attack|defense|crit\w*|AP|cards? drawn|draw)\b/i.test(l.text) && !/\b(Damage Taken|Break Recovery)\b/i.test(l.text);
/** 5.0.139 (1.7): "Decrease the number of Break Recovery cards required by all Combatants by 1" helps everyone, not the wearer. */
const BREAK_TEAM = /Break Recovery cards? required by all Combatants/i;
/** 5.0.139: the words of a line's condition: the clause before the comma ("When an enemy with Shield is Hit by this unit"), else the line itself. */
function lineCondition(text: string): string {
  const clauses = text.split(',').map((s) => s.trim());
  const lead = clauses.length > 1 && /^(when|whenever|if|on|in|at|after|before|each|while|during|upon|for)\b/i.test(clauses[0]) ? clauses[0] : '';
  // The enemy state the effect needs ("enemies that have Shield", "a random enemy possessing DoT effects") when the lead clause does not state it.
  const state = /(?:\b(?:a random |all |an? )?enem(?:y|ies)|\btargets?)\s+(?:possessing|with|that have|that has|holding|under|in)\b[^,(]*/i.exec(text)?.[0].trim();
  // The frequency in the line's own brackets: "(1 time per battle)" -> "once per battle".
  const f = /\((\d+)\s+times?\s+per\s+(\w+)\)/i.exec(text);
  const freq = f ? (Number(f[1]) === 1 ? `once per ${f[2]}` : `${f[1]} times per ${f[2]}`) : '';
  const parts = [lead || (state ? '' : text.replace(/\s*\([^)]*\)\s*$/, '').trim()), state && !lead.includes(state) ? state : ''].filter(Boolean);
  const body = parts.join(', ');
  const out = freq ? `${body}, ${freq}` : body;
  return out.charAt(0).toLowerCase() + out.slice(1);
}
/** "when you hit a weakness (Weakness Attack) and when attacked": the condition words as one phrase that reads after "adds +x%" or "Fits if met:". */
export function whenPhrase(conds: string[]): string {
  // A condition that is only an enemy state ("enemies with Vulnerable") reads "against enemies with Vulnerable".
  const one = (c: string) => (/^(when|whenever|if|on|in|at|after|before|each|while|during|upon|for|against|to|once)\b|^\d/i.test(c) ? c : /^(?:an? |all |the |any )?(?:random )?(?:enem(?:y|ies)|targets?)\b/i.test(c) ? `against ${c}` : `when ${c}`);
  return conds.map(one).join(' and ');
}
/** A line the item's card filters or stacked-talent rule describes. */
const coveredByFilter = (item: RelicItem, l: RelicLine) =>
  ((item.cardFilters.length > 0 || limitedEffects(item).length > 0) && /\bCards?\b.*\bof this unit\b|\bAttack Cards?\b/i.test(l.text)) || (item.stackTalents.length > 0 && /stacked/i.test(l.text));

interface FilterJudgement {
  fit: Fit;
  rule: RuleId;
  reason: string;
  unconfirmed?: string;
  /** The full card list behind a short reason (shown as its hover title). */
  title?: string;
}

/**
 * Pieces the owner confirmed in the game, which outrank the data tables. Key: "<character>|<relic>". Empty since 2026-11-22: the owner corrected
 * the 2026-11-23 entry (Fragment of Condensed Radiance for Rossweisse): Equilux is not a Bind card, so the Fragment is not her pick.
 */
const CONFIRMED_IN_GAME: Record<string, string> = {};

function judgeFilters(item: RelicItem, c: AdvisorCharacter): FilterJudgement {
  const ego = EGO_OF_ATTRIBUTE[c.attribute];
  let result: FilterJudgement | null = null;
  // 5.0.138: the card limits of the piece's effects (cost, Basic, Extra Attack) decide which of the kit's cards it reaches, not only the
  // game's card filters. Without card filters the limits of the effects stand in for them.
  const limits: CardLimit[] = limitedEffects(item).map((e) => e.cards!);
  const filters = item.cardFilters.length
    ? item.cardFilters
    : (item.effects ?? []).filter((e) => e.cards && (e.cards.types.length || e.cards.talents.length || e.cards.egoTypes.length)).map((e) => ({ eff: e.eff, value: e.value as number | null, cardTypes: e.cards!.types, talents: e.cards!.talents, egoTypes: e.cards!.egoTypes }));
  const kitById = new Map(kitOf(c.id).map((k) => [k.id, k]));
  /** The card as the limits see it. Cost comes from the game's card data ('-1' = X-cost, which never meets a fixed cost limit). */
  const kitCards = kitOf(c.id);
  const limitCard = (k: PlayCard) => {
    const kc = kitById.get(k.id);
    // An epiphany the player chose for this card replaces it (its cost and talents can differ).
    const chosen = c.epiphanies?.[k.id] ? kitCards.find((x) => x.role === 'epiphany' && x.of === k.id && x.epiphany === c.epiphanies![k.id]) : undefined;
    const cost = chosen ? chosen.cost : Number(k.cost);
    const from = chosen ?? kc;
    return { category: chosen?.category ?? k.category, talents: chosen?.talents ?? k.talents, cost: Number.isFinite(cost) ? cost : -1, basic: !!kc?.basic, extra: !!from?.effects.some((e) => e.kind === 'damage' && e.extra && !e.status) };
  };
  for (const f of filters) {
    if (f.egoTypes.length && !f.egoTypes.includes(ego)) {
      return { fit: 'no', rule: 'R1', reason: `Only reaches ${f.egoTypes.map((e) => EGO_NAME[e] ?? e).join('/')} cards; ${c.name} is ${ATTRIBUTE_NAME[c.attribute] ?? c.attribute}.` };
    }
    const typeWord = [limits.length && limits.every((l) => l.basicOnly) ? 'Basic' : '', f.cardTypes.map(typeName).join('/')].filter(Boolean).join(' ');
    const talentWord = f.talents.map(talentName).join(' + ');
    const ofType = c.cards.filter((k) => (!f.cardTypes.length || f.cardTypes.includes(k.category)) && f.talents.every((t) => k.talents.includes(t)));
    const matching = limits.length ? ofType.filter((k) => limits.some((l) => meetsExtraLimit(l, limitCard(k)))) : ofType;
    if (!matching.length && ofType.length) {
      // An epiphany version of one of those cards may meet the limit: "only with the epiphany", never "has no such card".
      const ep = kitCards.find((x) => {
        if (x.role !== 'epiphany' || !x.of || !ofType.some((k) => k.id === x.of)) return false;
        const base = kitById.get(x.of);
        return limits.some((l) => meetsExtraLimit(l, { category: x.category, talents: x.talents, cost: x.cost, basic: !!base?.basic, extra: x.effects.some((e) => e.kind === 'damage' && e.extra && !e.status) }));
      });
      if (ep) return { fit: 'partial', rule: 'R2', reason: epiphanyOnlyText(kitCards, ep), unconfirmed: `Only with an epiphany of ${cardLabel(kitById.get(ep.of!)!)} that is not chosen in the Relics compare panel.` };
      // The kit has cards of the type, but none meets the cost / Basic / Extra Attack limit ("Tressa has no Attack cards with cost 0.").
      const l = limits[0];
      return { fit: 'no', rule: 'R2', reason: noCardsText(c.name, { ...l, types: l.types.length ? l.types : f.cardTypes, talents: l.talents.length ? l.talents : f.talents }) };
    }
    if (matching.length) {
      const cost = limits.length ? costPhrase(limits[0]) : '';
      const limitText = cost ? ` ${cost}` : '';
      // 2026-12-12 (the owner): the reason is short ("Rossweisse is Justice and uses Attack cards (5)"); the full list is its hover title.
      const listed = [...new Set(matching.map((k) => k.name))];
      const nameTitle = `${talentWord ? `${talentWord} ` : ''}${typeWord} cards${limitText}: ${listed.join(', ')}`;
      const why = f.egoTypes.length ? `${c.name} is ${ATTRIBUTE_NAME[c.attribute]} and uses ${typeWord} cards${limitText} (${listed.length}).` : `${c.name} has ${talentWord ? `${talentWord} ` : ''}${typeWord} cards${limitText} (${listed.length}).`;
      result = { fit: 'fits', rule: f.egoTypes.length ? 'R1' : 'R2', reason: why, title: nameTitle };
      continue;
    }
    const withTalent = f.talents.length ? c.cards.filter((k) => f.talents.every((t) => k.talents.includes(t))) : [];
    if (withTalent.length) {
      const confirmed = CONFIRMED_IN_GAME[`${c.id}|${item.id}`];
      if (confirmed) return { fit: 'fits', rule: 'R2', reason: `${c.name} has ${talentWord} cards (${names(withTalent)}). ${confirmed}` };
      // R2 (the owner, 2026-11-22): Bind cards of another type never count for a "Bind Attack Cards" piece (Equilux is not a Bind card).
      return {
        fit: 'no',
        rule: 'R2',
        reason: `${c.name} has ${talentWord} cards (${names(withTalent)}) but they are ${[...new Set(withTalent.map((k) => typeName(k.category)))].join('/')} cards; the piece needs ${talentWord} ${typeWord} cards.`,
      };
    }
    return { fit: 'no', rule: 'R2', reason: `${c.name} has no ${talentWord ? `${talentWord} ` : ''}${typeWord} cards.` };
  }
  return result ?? { fit: 'unknown', rule: 'none', reason: 'No card rule applies.' };
}

/** Keeps the wearer standing: a heal, a shield or damage reduction on this unit. */
const survivalLine = (l: RelicLine) => !ENEMY_SHIELD.test(l.text) && (l.kinds.includes('heal') || l.kinds.includes('shield') || /Damage Reduction|\bHeal\b|\bShield\b/i.test(l.text));
/** 1.7: a line about a SHIELD ON THE ENEMY or target ("against targets holding Shield") is tagged shield by the game but never keeps the wearer standing. */
const ENEMY_SHIELD = /\b(enem\w*|targets?)\b[^,]{0,30}\bShield\b/i;
/** AP / energy or card draw: utility a support uses for the team. */
const utilityLine = (l: RelicLine) => l.kinds.includes('energy') || /\bAP\b|\bdraw\b/i.test(l.text);
/** Raises the wearer's own damage (damage, crit). */
const personalDamageLine = (l: RelicLine) => l.kinds.includes('damage') || l.kinds.includes('crit');
/**
 * Real damage: the game tags "Damage Reduction" lines with the damage kind, so those words are removed before looking for damage
 * ("+20% Damage, 1 Damage Reduction" stays a damage line; "gain 2 Damage Reduction" does not).
 */
const realDamageLine = (l: RelicLine) => personalDamageLine(l) && (!/Damage Reduction/i.test(l.text) || /\b(Damage|Attack)\b|Crit/i.test(l.text.replace(/Damage Reduction/gi, '')));
/** A line that only keeps the wearer standing (heal, shield, damage reduction) and adds no damage. */
const survivalOnlyLine = (l: RelicLine) => survivalLine(l) && !realDamageLine(l);

/**
 * A support build (the owner, 2026-11-22: relic suggestions follow the build recommendation): team lines count first, then survival and
 * utility; the wearer's own damage does not count, whatever cards the kit has (Blazebell has Bind cards but is a support).
 */
function judgeSupportLine(l: RelicLine, c: AdvisorCharacter): LineVerdict | null {
  const out = (fit: Fit, rule: RuleId, reason: string): LineVerdict => ({ text: shownText(l), fit, rule, reason });
  if (l.scope === 'team' || l.scopeHint === 'team') return out('fits', 'R6', `${lineSentence(l, c)}${TEAM_WORDS.test(l.text) ? ' It helps the team.' : ''}`);
  if (isCost(l)) return null;
  if (enemyDependent(l.text)) return null;
  if (survivalLine(l)) {
    // 1.6: a Heal / Defense theme of the game's Save Data gives the theme reason; otherwise the role reason.
    const theme = survivalThemeFor(l.text, c);
    if (theme) return { ...out('fits', 'R4', themeReason(c, theme)), themed: true };
    return { ...out('fits', 'role', lineSentence(l, c)), keeps: true };
  }
  if (utilityLine(l)) return out('fits', 'role', lineSentence(l, c, '; a support turns it into help for the team'));
  if (personalDamageLine(l)) return out('no', 'role', lineSentence(l, c, "; that is not this build's job"));
  return null;
}

function judgeLine(item: RelicItem, l: RelicLine, c: AdvisorCharacter): LineVerdict {
  const out = (fit: Fit, rule: RuleId, reason: string): LineVerdict => ({ text: shownText(l), fit, rule, reason });
  if (BREAK_TEAM.test(l.text)) return out('team', 'R6', 'Helps the team: fewer Break Recovery cards needed.');
  if (c.role === 'support') {
    const v = judgeSupportLine(l, c);
    if (v) return v;
  }
  if (l.scope === 'team') return out('team', 'R6', `${lineSentence(l, c)}${TEAM_WORDS.test(l.text) ? ' It helps the team, not the wearer.' : ''}`);
  if (isCost(l)) return out('unknown', 'cost', 'A drawback of this piece; it is shown but not subtracted from the rank.');
  if (enemyDependent(l.text)) {
    // Phase 1b: a theme of the game's Save Data comes first: a weakness line for a Weakness Attack character, "enemies with Vulnerable" for a Vulnerable one.
    const theme = themeFor(l.text, c);
    if (theme) return { ...out('fits', 'R4', themeReason(c, theme)), themed: true };
    // 5.0.139 (1.4): a piece that depends on the enemy fits if its condition is met; the item-level judgement adds the numbers.
    // A Weakness Attack only happens against enemies weak to the attacker's attribute: say that, never "hits a weakness".
    const condition = /Weakness Attack/i.test(l.text) ? weakCondition(c.attribute) : lineCondition(l.text);
    return { ...out('if', 'R5', `Only works ${whenPhrase([condition])}.`), condition };
  }
  // 1.6 (the owner 2026-11-30): a damage dealer's pieces are ranked on damage; a heal, shield or damage-reduction line keeps the wearer standing and
  // is not a fit for it. A piece with such a line plus a damage or stat line is judged on the other line.
  // A line that also carries a character stat ("+15% Defense, 20% Shield Retention") goes on to R3: the stat can raise a DEF scaler's damage.
  const hasCharStat = !!l.stats?.some((s) => s.stat !== 'shieldGain' && s.stat !== 'healAmount');
  if (c.role === 'dps' && survivalOnlyLine(l) && !hasCharStat) {
    return { ...out('no', 'role', lineSentence(l, c, `; it keeps ${c.name} standing, and a damage dealer's pieces are ranked on damage`)), keeps: true };
  }
  if (coveredByFilter(item, l)) {
    for (const t of item.stackTalents) {
      const have = c.cards.filter((k) => k.talents.includes(t));
      if (!have.length) return out('no', 'R2', `${c.name} has no ${talentName(t)} cards.`);
      return out('fits', 'R2', `${c.name} has ${talentName(t)} cards (${names(have)}); each one stacked counts.`);
    }
    const j = judgeFilters(item, c);
    return { ...out(j.fit, j.rule, j.reason), ...(j.title ? { title: j.title } : {}) };
  }
  // Shield Gain / Heal Amount (5.0.125) are not character stats: such lines are judged by the kit and tags below, as before they had numbers.
  const statLine = l.stats?.filter((s) => s.stat !== 'shieldGain' && s.stat !== 'healAmount') ?? [];
  if (statLine.length && l.stats) {
    const wanted = l.stats.map((s) => STAT_OF_RELIC_STAT[s.stat]).filter(Boolean);
    const cri = c.relicTags.includes('cri') && l.stats.some((s) => s.stat === 'critRate' || s.stat === 'critDmg');
    const recommended = cri || wanted.some((s) => c.validStats.includes(s));
    // 5.0.138: for a damage dealer an always-on stat line counts when the estimate says the build gains from it (+18% Attack); the game's
    // recommended-stat list and the Crit tag only add wording. A stat the build gains nothing from (Crit Chance at the cap) stays unknown.
    if (c.role === 'dps' && !l.condition && !l.frequency) {
      const g = statLineGain(item, statLine, c.id, c.name, c.attribute, slotBuild(c, item.slot));
      if (g) {
        const what = statLine.map((s) => STAT_NAME[s.stat] ?? s.stat).join(' and ');
        if (g.gain >= 0.05) {
          // 5.0.141 (the owner): plain words: the scaling type, the piece's own number and what it does to the hit (plainReason is the one text for this).
          return out('fits', 'R3', plainReason({ name: c.name, stats: statLine, gain: g.gain, card: g.card, cardCount: g.count, bestGain: g.bestGain }));
        }
        // 5.0.139: Crit Chance at the cap says so; the item-level judgement turns this into a "no" when nothing else on the piece helps.
        const atCap = statLine.every((s) => s.stat === 'critRate') && ((slotBuild(c, item.slot)?.critRate ?? genericCritRate(c.isSupport))) >= 100;
        return { ...out('unknown', 'R3', atCap ? `Crit Chance is at the cap on this build, so it adds nothing to ${c.name}'s damage.` : `Adds nothing to ${c.name}'s damage on this build.`), noDamageStat: what, noDamageReason: plainReason({ name: c.name, stats: statLine, gain: null, card: g.card }) };
      }
    }
    if (cri || wanted.some((s) => c.validStats.includes(s))) return out('fits', 'R3', cri ? `Crit is one of the game's tags for ${c.name}.` : `A stat in the game's recommended list for ${c.name}.`);
    return out('unknown', 'R3', `Not in the game's recommended stats for ${c.name}.`);
  }
  const kit = new Map(c.cards.flatMap((k) => k.keywords.map((w) => [w.toLowerCase(), w] as const)));
  // the owner 2026-11-30: one card that gives Shield / Heal is not a play style: survival keywords never count as a card match, and the game's
  // heal / shield tags no longer make a fit.
  const hit = l.keywords.filter((w) => kit.has(w.toLowerCase()) && !['use', 'activate', 'critical'].includes(w.toLowerCase()) && !SURVIVAL_WORD.test(w)).map((w) => kit.get(w.toLowerCase())!);
  if (hit.length) return out('fits', 'R4', `${c.name}'s cards use ${hit.join(', ')}.`);
  const theme = themeFor(l.text, c);
  if (theme) return { ...out('fits', 'R4', themeReason(c, theme)), themed: true };
  return out('unknown', 'R4', `Nothing in ${c.name}'s cards or the game's Save Data themes points to this effect.`);
}

const verdictCache = new Map<string, RelicVerdict>();
/** The most verdicts kept: a simple least-recently-used cut keeps a long session (many builds, many pools) from growing the cache without end. */
const MAX_VERDICTS = 5000;
/** For tests: forget the cached verdicts and pools. */
export function clearRelicAdvisorCache(): void {
  verdictCache.clear();
  poolCache.clear();
}

/**
 * Judge one piece for one combatant (rules R1-R6). 5.0.136: cached, because a wider pool judges hundreds of pieces per combatant; the judgement reads
 * only static game data (kitGain, damageEstimate and characterPlay never read the store) and no caller changes a verdict, so verdicts are shared.
 */
export function judgeRelic(item: RelicItem, c: AdvisorCharacter): RelicVerdict {
  const key = `${c.id}|${c.role}|${c.roleSource}|${c.attribute}|${c.validStats.join(',')}|${c.relicTags.join(',')}|${c.isSupport}|${buildKey(slotBuild(c, item.slot))}|${c.countWeakness ? 'w' : '-'}|${Object.entries(c.epiphanies ?? {}).map(([k, n]) => `${k}:${n}`).join(',')}|${item.id}`;
  let v = verdictCache.get(key);
  if (v) {
    verdictCache.delete(key);
  } else {
    v = judgeRelicUncached(item, c);
    if (verdictCache.size >= MAX_VERDICTS) verdictCache.delete(verdictCache.keys().next().value as string);
  }
  verdictCache.set(key, v);
  return v;
}

const TEAM_WORDS = /\b(ally|allies|Combatants?|team)\b/i;
const plainCache = new WeakMap<RelicItem, RelicItem>();
/**
 * 5.0.139: the piece as the fit logic reads it. The names of the cards a line creates ("create 1 Shield Blast") are shown to the player but are
 * never evidence of an effect, so they read "a special card" here (the same text the advisor judged before the names were added).
 */
/**
 * 2026-12-12 (the owner, item 7): the import keeps the OLD wording in `text` ("Discarded by an ally") although the game's current wording says "this unit"
 * (Dimensional Cube, eq_dll_ca_006, ...). The scope now comes from the game text, but the reasons and condition notes are built from `text`,
 * so a line the game no longer words with ally / allies / Combatant is read in the game's wording.
 */
const readsGameWording = (l: RelicLine): boolean => !!l.gameText && l.gameText !== l.text && TEAM_WORDS.test(l.text) && !TEAM_WORDS.test(l.gameText);
export function plainItem(item: RelicItem): RelicItem {
  if (!item.lines.some((l) => l.createdCards?.length || readsGameWording(l))) return item;
  let hit = plainCache.get(item);
  if (!hit) {
    hit = { ...item, lines: item.lines.map((l) => {
      const base = readsGameWording(l) ? { ...l, text: l.gameText! } : l;
      return { ...base, text: (l.createdCards ?? []).reduce((t, n) => t.replace(n, 'a special card'), base.text) };
    }) };
    plainCache.set(item, hit);
  }
  return hit;
}

/** What the piece's damage lines do for the character, in plain words ("Raises Rei's damage by 15% when a card is Discarded"). */
function ownDamageWords(item: RelicItem, c: AdvisorCharacter): string {
  const l = item.lines.find((x) => personalDamageLine(x) && !survivalOnlyLine(x)) ?? item.lines[0];
  return l ? lineWords(l, c).what : `Raises ${c.name}'s own damage`;
}

function judgeRelicUncached(original: RelicItem, c: AdvisorCharacter): RelicVerdict {
  const item = plainItem(original);
  const lines = item.lines.map((l) => judgeLine(item, l, c));
  const counted = lines.filter((l) => l.rule !== 'cost' && l.fit !== 'team');
  // What decides the rank: a talent or attribute match (DPS) or a team line (support) outranks a stat, keyword, survival or utility match.
  const talentRule = (l: LineVerdict) => (l.rule === 'R1' || l.rule === 'R2' || (l.rule === 'R6' && l.fit === 'fits') ? 1 : 0);
  const best = [...counted].sort((a, b) => FIT_RANK[b.fit] - FIT_RANK[a.fit] || talentRule(b) - talentRule(a) || Number(!!b.themed) - Number(!!a.themed))[0];
  const fit: Fit = best ? best.fit : lines.some((l) => l.fit === 'team') ? 'team' : 'unknown';
  const basis: 0 | 1 | 2 = best && (best.fit === 'fits' || best.fit === 'partial') ? (talentRule(best) ? 2 : 1) : 0;
  const costs = lines.filter((l) => l.rule === 'cost').map((l) => l.text);
  // the owner, 2026-11-27: the Why line keeps concrete reasons (attribute, named card keywords, stats); lines that only restate the role are left out.
  // 1.6: the "Keeps {name} standing ..." reason of a damage dealer is the real reason a survival-only piece is a no, so it stays.
  const restatesRole = (l: LineVerdict) => l.rule === 'role' && l.fit === 'no' && !l.keeps;
  let reasons = (best ? [best] : lines.filter((l) => l.fit === 'team')).filter((l) => !restatesRole(l)).map((l) => l.reason);
  // 5.0.127 (the owner): the same kit check as the compare panel. A piece whose every effect needs something the character's own cards never do
  // is not a fit, whatever its text matches; otherwise the estimated gain joins the Why line and orders pieces of the same fit.
  const gain = kitGain(item, c.id, c.name, c.attribute, c.isSupport, slotBuild(c, item.slot), !!c.countWeakness, c.epiphanies);
  let finalFit = fit;
  // 5.0.139 (1.2): for a damage dealer a piece its kit can never trigger is a "no", whatever the text fit was; team-only pieces keep 'team'.
  if (gain.neverTriggers && (fit === 'fits' || fit === 'partial' || (c.role === 'dps' && fit !== 'no' && fit !== 'team'))) {
    finalFit = 'no';
    reasons = [gain.neverTriggers];
  }
  let noEstimate: RelicVerdict['noEstimate'];
  let ownEffect: string | undefined;
  let ownFixed: RelicVerdict['ownFixed'];
  // A text match that the card checks turn into a partial fit adds nothing to the cards the estimate uses: for a damage dealer it is not a regular pick
  // (unless a Save Data theme is what matched).
  const reachOnly = c.role === 'dps' && gain.gain < 0.05 && !best?.themed;
  // Phase 1b: the piece only reaches a card the game's Save Data does not build around: a partial fit, with the reason.
  if (gain.offFocus && finalFit === 'fits') {
    finalFit = 'partial';
    reasons = [offFocusText(gain, c.name)];
    if (reachOnly) noEstimate = 'reach';
  }
  // The card limit is met only by an epiphany version the player has not chosen: partial, and its gain stays 0.
  if (gain.epiphanyOnly && finalFit === 'fits') {
    finalFit = 'partial';
    reasons = [epiphanyOnlyText(kitOf(c.id), gain.epiphanyOnly)];
    if (reachOnly) noEstimate = 'reach';
  }
  // A partial fit the card rules gave directly (an epiphany version of a card meets the limit) is the same case.
  if (finalFit === 'partial' && reachOnly) noEstimate = 'reach';
  // 5.0.139 (1.2-1.4): for a damage dealer the math decides what the text could not: gain -> fits, only an if-met gain -> "Fits if met",
  // nothing but a utility effect -> utility, a stat the damage does not use -> no.
  let outBasis: 0 | 1 | 2 = finalFit === fit ? basis : 0;
  let conditions: string[] | undefined;
  if (c.role === 'dps' && !gain.neverTriggers && (finalFit === 'unknown' || finalFit === 'if')) {
    const by = gain.reachedBy ? ` Reached by ${gain.reachedBy}.` : '';
    const ifLine = lines.find((l) => l.fit === 'if' && l.condition);
    if (gain.row === 'normal' && gain.gain >= 0.05) {
      finalFit = 'fits';
      outBasis = 1;
      // 5.0.141: a piece made only of stat effects (Crit DMG per stack, Damage Amount ...) reads like the stat lines: its own number, stacks counted.
      const own = plainEffectStats(item, c);
      reasons = [own
        ? `${plainReason({ name: c.name, stats: own, gain: gain.gain, card: gain.card, cardCount: gain.focus?.count, bestGain: gain.focus?.best.gain })}${by}${attackPlayStyle(c, gain)}`
        : `${damageSentence(item, c.name, gain.gain, gain.notes.find((n) => /^Counted because/.test(n)) && !gain.notes.some((n) => /^Counted on/.test(n)) && (gain.alwaysGain ?? 0) < 0.05 ? weakCondition(c.attribute) : '', gain.notes.length === 0, '', gain.card)}${by}${attackPlayStyle(c, gain)}`];
    } else if (gain.ifMet && gain.ifMet.gain >= 0.05) {
      finalFit = 'if';
      outBasis = 0;
      conditions = gain.ifMet.conditions;
      reasons = [`${damageSentence(item, c.name, gain.ifMet.gain, whenPhrase(conditions), false, ifStacksText(gain.ifMet), gain.card)}${by}`];
    } else if (finalFit === 'if') {
      // Text-only condition (no number): the line's own words, with the effect named when it can be (Core Disassembler: Tenacity Damage).
      const what = utilityWhat(original, true);
      conditions = ifLine ? [ifLine.condition!] : [];
      reasons = [`Only works ${whenPhrase(conditions)}${what.length ? ` (${what.join(', ')})` : ''}.${by}`];
    } else {
      const names = utilityWhat(original);
      const nothing = lines.find((l) => l.noDamageStat);
      const hasDamage = hasDamageEffect(item);
      const reach = cardReach(item, c, gain);
      const own = ownDamage(item, c, gain);
      if (reach) {
        finalFit = reach.fit;
        reasons = [reach.reason];
        if (reach.fit === 'partial') noEstimate = 'reach';
      } else if (own) {
        // Damage of its own with no number in the hit estimate: fits (gain 0, ranks after every estimated piece, never a regular pick)
        // or "Fits if met" with the condition.
        finalFit = own.fit;
        outBasis = own.fit === 'fits' ? 1 : 0;
        conditions = own.conditions;
        reasons = [own.reason];
        if (own.fit === 'fits') { noEstimate = own.kind; ownEffect = own.effect; ownFixed = own.fixed; }
      } else if (names.length && !hasDamage) {
        finalFit = 'utility';
        conditions = names;
        reasons = [`Utility: ${names.join(', ')}; this relic does not add to ${c.name}'s damage.`];
      } else if (nothing) {
        finalFit = 'no';
        reasons = [/at the cap/.test(nothing.reason) ? nothing.reason : nothing.noDamageReason ?? `Raises ${nothing.noDamageStat}, which ${c.name}'s damage does not use.`];
      } else if (!hasDamage && !item.lines.every((l) => l.kinds.includes('flavor'))) {
        finalFit = 'utility';
        conditions = ['a utility effect'];
        reasons = [`Utility: a utility effect; this relic does not add to ${c.name}'s damage.`];
      } else if (hasDamage) {
        const ownEffects = (item.effects ?? []).some((e) => e.kind === 'procDamage' || e.kind === 'statusBoost' || damagingStatus(e));
        if (ownEffects) {
          // Stays unknown: the damage is real (Fixed Damage, a damaging status) but the average-hit estimate does not count it, so there is no number.
          reasons = [`Deals separate damage${names.length ? ` (${names.join(', ')})` : ''} that the average-hit estimate does not count, so no number is shown.`];
        } else {
          // A crit / damage / Attack effect that adds 0 on this build (Crit Chance at the cap, a limit the estimate cannot reach): "adds nothing", never "damage of its own".
          const critOnly = (item.effects ?? []).every((e) => e.kind === 'critRate');
          const capped = critOnly && ((slotBuild(c, item.slot)?.critRate ?? genericCritRate(c.isSupport))) >= 100;
          finalFit = 'no';
          reasons = [capped ? `Crit Chance is at the cap on this build, so it adds nothing to ${c.name}'s damage.` : `Adds nothing to ${c.name}'s damage on this build.`];
        }
      }
    }
  }
  // 2026-12-12 (the owner): a damage dealer's piece whose lines add no damage to the wearer (no estimate gain, no damage / crit / Attack stat effect: Crushed Angel Feather
  // delays the enemies' next action) is utility, whatever the text match said. It is never the slot's regular pick, never Best in slot, and counts for no world.
  if (c.role === 'dps' && (finalFit === 'fits' || finalFit === 'partial') && gain.gain < 0.05 && !(gain.ifMet && gain.ifMet.gain >= 0.05) && !noEstimate && !best?.themed
    && !item.stackTalents.length && !hasDamageEffect(item) && !item.lines.some((l) => personalDamageLine(l) || l.stats?.length || l.kinds.includes('stat'))) {
    const names = utilityWhat(original);
    if (names.length) {
      finalFit = 'utility';
      outBasis = 0;
      conditions = names;
      reasons = [`Utility: ${names.join(', ')}; this relic does not add to ${c.name}'s damage.`];
    }
  }
  // 5.0.139 (follow-up): a support's "unknown" piece is judged by what it does: damage of its own is not this build's job ("no", the existing role
  // reason), a status or a created card is utility. Neither is ever a support's pick, so the support ordering does not change. Defense / Health
  // lines that are not in the game's recommended stats stay unknown.
  if (c.role === 'support' && finalFit === 'unknown' && fit === 'unknown' && !lines.some((l) => l.rule === 'R3')) {
    const ownDamageEffect = (item.effects ?? []).some((e) => e.kind === 'procDamage' || e.kind === 'statusBoost' || (e.kind === 'status' && (statusInfo(e.status ?? '')?.parts.some((p) => p.value > 0) ?? false)));
    const names = utilityWhat(original);
    if (gain.neverTriggers) {
      finalFit = 'no';
      reasons = [gain.neverTriggers];
    } else if (ownDamageEffect) {
      finalFit = 'no';
      reasons = [`${ownDamageWords(item, c)}; that is not this build's job.`];
    } else if (names.length || !item.lines.every((l) => l.kinds.includes('flavor'))) {
      finalFit = 'utility';
      conditions = names.length ? names : ['a utility effect'];
      reasons = [`Utility: ${conditions.join(', ')}; this relic does not add to ${c.name}'s Shield or Heal.`];
    }
    outBasis = 0;
  }
  // the owner, 2026-12-10: a support's piece is valued on what it gives the team. A team-damage line its kit can never trigger (Nia's cards never gain AP) with nothing
  // else of team value is a "no"; a piece with team damage says how much it adds for the usual partners.
  const team = c.role === 'support' ? supportValues(item, c) : undefined;
  if (team && finalFit === 'fits' && finalFit === fit) {
    if (team.never && !team.teamDamage && !team.enabler && !team.teamSurvival && !team.own && lines.every((l) => l.rule === 'cost' || l.rule === 'R6' || l.fit === 'no')) {
      finalFit = 'no';
      outBasis = 0;
      reasons = [`${team.never}.`];
    } else if (team.reason && lines.some((l) => l.rule === 'R6')) {
      reasons = [team.reason, ...reasons.filter((r) => !lines.some((l) => l.rule === 'R6' && l.fit === 'fits' && l.reason === r))];
    }
  }
  // A piece that stays 'fits' / 'partial' by the text and has a count trigger on Attack Cards says how the kit plays them (1.3).
  if (c.role === 'dps' && (finalFit === 'fits' || finalFit === 'partial') && finalFit === fit && gain.attackRhythm && !reasons.some((r) => /plays many Attack Cards/.test(r))) {
    const style = attackPlayStyle(c, gain);
    if (style && reasons.length) reasons = [`${reasons[0]}${style}`, ...reasons.slice(1)];
  }
  const unconfirmed: string[] = [];
  if (finalFit === 'partial') unconfirmed.push(judgeFilters(item, c).unconfirmed ?? 'Only part of the effect applies.');
  if (counted.some((l) => l.rule === 'R5') && finalFit !== 'fits') unconfirmed.push('Depends on the enemy, which the game data cannot predict.');
  else if (finalFit === 'if') unconfirmed.push("The game data doesn't say how often this condition is met in a fight.");
  if (finalFit === 'unknown' && fit === 'unknown') unconfirmed.push("The game data doesn't show whether this character's kit can trigger this effect.");
  if (c.roleSource === 'guess') unconfirmed.push(`Estimate: there is no build recommendation for ${c.name}, so the role is inferred from the game's recommended stats.`);
  // 5.0.138: a damage dealer's piece the math says helps (gain above 0) shows its estimate even when the text match is unknown.
  const estimate = finalFit === 'fits' || finalFit === 'partial' || finalFit === 'if' || (c.role === 'dps' && finalFit === 'unknown' && !gain.neverTriggers) ? gainText(gain) : null;
  // Support: a line that depends on the enemy gives 'if' with its condition.
  if (finalFit === 'if' && !conditions) conditions = gain.ifMet?.conditions ?? lines.filter((l) => l.fit === 'if' && l.condition).map((l) => l.condition!);
  const usage = relicUsage(c.id, original.id) ?? undefined;
  return { item: original, fit: finalFit, basis: outBasis, themed: finalFit === fit && !!best?.themed, lines, reasons, ...(best?.title && reasons[0] === best.reason ? { reasonTitle: best.title } : {}), conditions, noEstimate, ownEffect, ownFixed, costs, unconfirmed, noStack: item.noStack, gain, estimate, team, ...(usage ? { usage } : {}) };
}

/**
 * 5.0.141: the piece's own numbers when every effect is a plain stat (Attack, Defense, Crit, Damage Amount), a stacking one at its resolved stacks
 * (relicLineState); null when the piece does anything else.
 */
function plainEffectStats(item: RelicItem, c: AdvisorCharacter): { stat: string; value: number }[] | null {
  const effects = item.effects ?? [];
  if (!effects.length || !effects.every((e) => PLAIN_STAT_KINDS.has(e.kind) && e.valueType === 'VALUE_COMMON' && !e.perEnemy && !e.chance && !e.frequency && !e.cards && (e.condition === null || !!e.maxStacks))) return null;
  const sums = new Map<string, number>();
  effects.forEach((e, i) => {
    const stacks = e.maxStacks ? relicLineState(c.id, item, i)?.stacks ?? 0 : 1;
    sums.set(e.kind, (sums.get(e.kind) ?? 0) + e.value * stacks);
  });
  return [...sums].map(([stat, value]) => ({ stat, value }));
}

/** Why a piece that only reaches an off-focus card is a partial fit (a starting Basic attack has its own words, the owner 2026-12-05). */
function offFocusText(gain: KitGain, name: string): string {
  const card = cardLabel(gain.offFocus!);
  return gain.offFocusBasic
    ? `Only helps ${name}'s starting Basic Attack (${card}); none of the other cards are Basic, so only this piece's stats count.`
    : `Only helps ${card}, which the game's Save Data for ${name} does not build around.`;
}

/**
 * 5.0.139 (1.2): a piece whose damage effects all reach only some cards (All-Target attacks, 2-Cost Exhaust cards ...) and adds nothing to the cards
 * the estimate uses: "no" when no damage card of the kit is reached, else "partial" naming the card it does reach. Null when the check does not apply.
 */
function cardReach(item: RelicItem, c: AdvisorCharacter, gain: KitGain): { fit: Fit; reason: string } | null {
  // The kit check already knows two cases (one function, rule 5): an epiphany version meets the limit, or only a card the Save Data does not build around does.
  if (gain.epiphanyOnly) return { fit: 'partial', reason: epiphanyOnlyText(kitOf(c.id), gain.epiphanyOnly) };
  if (gain.offFocus) return { fit: 'partial', reason: offFocusText(gain, c.name) };
  const damage = (item.effects ?? []).filter((e) => ['damageAmount', 'critDmg', 'critRate', 'hitAdd', 'atkPct'].includes(e.kind));
  if (!damage.length || !damage.every((e) => e.cards)) return null;
  const ego = EGO_OF_ATTRIBUTE[c.attribute] ?? '';
  const kit = kitOf(c.id);
  // The cards the estimate uses: the Save Data cards, else the main card (gain.card).
  const used = damagingFocusCards(c.id);
  const estimated = used.length ? used : gain.card ? [gain.card] : [];
  if (estimated.some((k) => damage.some((e) => qualifies(e, k, ego).ok))) return null;
  const reached = kit.find((k) => k.role !== 'epiphany' && k.effects.some((e) => e.kind === 'damage' && !e.status) && damage.some((e) => qualifies(e, k, ego).ok));
  if (reached) return { fit: 'partial', reason: used.length ? `Only helps ${cardLabel(reached)}, which the game's Save Data for ${c.name} does not build around.` : `Only helps ${cardLabel(reached)}, not the card the estimate uses.` };
  const viaEpiphany = kit.find((k) => k.role === 'epiphany' && k.effects.some((e) => e.kind === 'damage' && !e.status) && damage.some((e) => qualifies(e, k, ego).ok));
  if (viaEpiphany) return { fit: 'partial', reason: epiphanyOnlyText(kit, viaEpiphany) };
  const l = damage[0].cards!;
  return { fit: 'no', reason: `${c.name} has no ${l.allTarget ? 'All-Target ' : ''}${limitWords(l)}.` };
}

/** 5.0.139 (1.2): does the piece change the wearer's damage at all (a damage, crit or Attack effect, a proc, or a status that hurts or amplifies)? */
const DAMAGE_EFFECT_KINDS = new Set(['damageAmount', 'critDmg', 'critRate', 'hitAdd', 'atkPct', 'procDamage', 'statusBoost']);
function hasDamageEffect(item: RelicItem): boolean {
  return (item.effects ?? []).some((e) => DAMAGE_EFFECT_KINDS.has(e.kind) || damagingStatus(e));
}
/** A status effect whose status hurts, raises damage taken, adds Damage Amount per stack or boosts another status. */
function damagingStatus(e: RelicItem['effects'] extends (infer T)[] | undefined ? T : never): boolean {
  if (e.kind !== 'status') return false;
  const s = statusInfo(e.status ?? '');
  return !!s && (s.parts.some((p) => p.value > 0) || (s.damageTaken ?? 0) > 0 || (s.damageAmountPerStack ?? 0) > 0 || !!s.boosts);
}

/**
 * 5.0.139 (follow-up): a piece with damage of its own that the hit estimate has no number for: a Fixed Damage proc, a damaging status (Counterattack,
 * Mark, Agony), a status that makes enemies take more damage (Vulnerable) or a boost of such a status. Read from the effect kinds and the
 * statuses' keyword data. A trigger the kit reaches with no outside condition (timing, its own Attack / Upgrade Card use) = 'fits' (gain 0, so it
 * ranks after every piece with an estimate); a trigger that needs the fight or the enemy (being attacked, an enemy defeated, N Shield gains) =
 * 'if' with the condition and the effect named. Effects the kit can never trigger are skipped (the all-blocked case is the never-triggers "no").
 */
/** An enemy state on the line beyond the timing ("a random enemy possessing DoT effects", "enemies that have Shield"): the trigger needs the fight. */
const ENEMY_STATE = /\bpossessing\b|\benem(?:y|ies)\s+(?:with|that have|that has|holding|under)\b|\btargets?\s+(?:with|that have|holding|in|under)\b/i;

function ownDamage(item: RelicItem, c: AdvisorCharacter, gain: KitGain): { fit: 'fits' | 'if'; kind: 'own' | 'debuff'; effect: string; reason: string; conditions?: string[]; fixed?: RelicVerdict['ownFixed'] } | null {
  const kit = kitOf(c.id);
  const ctx = { name: c.name, abilities: kitAbilities(kit, kit.filter((k) => k.role === 'epiphany')), kit };
  type Found = { free: boolean; cond: string; label: string; taken: string | null; by?: string; plain?: number };
  const found: Found[] = [];
  for (const e of item.effects ?? []) {
    const s = e.status ? statusInfo(e.status) : undefined;
    const isProc = e.kind === 'procDamage';
    const isStatus = e.kind === 'status' && damagingStatus(e);
    const isBoost = e.kind === 'statusBoost' && !!s;
    if (!isProc && !isStatus && !isBoost) continue;
    const check = checkCondition(e.condition, ctx);
    if (!check.met) continue;
    const line = (s && item.lines.find((l) => l.text.toLowerCase().includes(s.name.toLowerCase()))) || item.lines.find((l) => l.text.includes(String(e.value))) || item.lines[0];
    // A status that only hurts "when taking Damage" (Counterattack) needs the fight, whenever it was applied.
    const fight = !!s && /^When taking Damage/i.test(s.text);
    const kitRule = e.condition ? KIT_CONDITIONS[e.condition] : undefined;
    const ownCards = !!check.generic; // "when an Attack / Upgrade Card of this unit is used"
    const enemyState = ENEMY_STATE.test(line.text) || enemyDependent(line.text);
    const free = !fight && !enemyState && (!e.condition || TIMING_IDS.has(e.condition) || ownCards);
    const cond = fight ? 'taking damage' : !e.condition ? '' : enemyState ? lineCondition(line.text) : line.timing && !kitRule ? `at ${line.timing}` : lineCondition(line.text);
    const label = isProc ? `${e.value}% Fixed Damage` : isBoost ? `+${e.value}% ${s!.name}` : `${e.value} ${s!.name}`;
    const taken = isStatus && s && (s.damageTaken ?? 0) > 0 && !s.parts.some((p) => p.value > 0) ? s.name : null;
    found.push({ free, cond, label, taken, by: check.by && !check.generic ? check.by : undefined, plain: isProc && e.valueType === 'VALUE_COMMON' ? e.value : undefined });
  }
  if (!found.length) return null;
  const free = found.find((f) => f.free);
  if (free) {
    const tail = 'the hit estimate does not count it, so it ranks after pieces that add to every hit';
    const effect = `${free.label}${free.cond ? ` ${free.cond}` : ''}`;
    if (free.taken) return { fit: 'fits', kind: 'debuff', effect, reason: `Applies ${free.taken} (enemies take more damage); ${tail}.` };
    // F4: Fixed Damage with a plain number: the amount is the estimate's own (kitGain's procs), never a second formula.
    const fx = free.plain !== undefined ? fixedDamage(gain, free.plain) : null;
    if (fx && gain.card) {
      const fixed = { amount: fx.amount, percent: fx.percent, card: cardLabel(gain.card) };
      return { fit: 'fits', kind: 'own', effect, fixed, reason: `Deals separate Fixed Damage: about ${fx.amount.toLocaleString('en-US')} (${fx.percent}% of one ${fixed.card} hit). Buffs, debuffs and critical hits do not change it. It triggers on a separate schedule, so it ranks after pieces that add to every hit.` };
    }
    return { fit: 'fits', kind: 'own', effect, reason: `Deals separate damage; ${tail}.` };
  }
  const f = found[0];
  return { fit: 'if', kind: 'own', effect: f.label, conditions: [f.cond], reason: `Deals separate damage ${whenPhrase([f.cond])}; the hit estimate does not count it.${f.by ? ` Reached by ${f.by}.` : ''}` };
}

/**
 * 5.0.139 (1.2): what a piece without a damage effect gives, read from its effect kinds, statuses and line kinds / keywords (Immunity, Weaken,
 * "creates Rocket Punch", Tenacity Damage (Break), EP, an Epiphany, AP / draw). `textOnly`: only the names of lines that have no effect rows.
 */
const ACTION_COUNT_UTILITY = "delays enemies' next action (raises their Action Count)";
export function utilityWhat(item: RelicItem, textOnly = false): string[] {
  const out: string[] = [];
  const add = (s: string) => { if (!out.includes(s)) out.push(s); };
  if (!textOnly) {
    for (const e of item.effects ?? []) {
      if (e.kind === 'status') { const s = statusInfo(e.status ?? ''); if (s?.name) add(s.name); }
      else if (e.kind === 'xAdd') add('X+1 for X-cost cards');
    }
  }
  for (const l of item.lines) {
    if (l.kinds.includes('flavor') || l.scope === 'team') continue;
    const kw = l.keywords.map((k) => k.toLowerCase());
    if (kw.includes('epiphany')) add('an Epiphany');
    if (kw.some((k) => k.startsWith('tenacity'))) add('Tenacity Damage (Break)');
    if (kw.includes('stockpile')) add('Stockpile');
    // Raising an enemy's Action Count delays its next action (the count is a countdown to it): good for the player, never a cost.
    if (/increase\s+Action Count of (all )?enem/i.test(l.text)) add(ACTION_COUNT_UTILITY);
    if (/\bgain\s+\d+\s+EP\b/.test(l.text)) add('EP');
    if (l.kinds.includes('energy') || kw.includes('ap') || kw.includes('draw')) add('AP / draw');
    // The names come from the importer's `createdCards` (the game's card names); a create line without them says "a special card" (no text guessing).
    if (l.kinds.includes('card') && /\bcreate\b/i.test(l.text)) add(l.createdCards?.length ? `creates ${l.createdCards.join(' and ')}` : 'creates a special card');
  }
  return out;
}

/** 5.0.139 (1.3): "Homing Laser costs 0", "Shining Core creates 2 Homing Laser L": how many Attack Cards the kit plays, from its non-epiphany cards. */
export function attackPlayExamples(characterId: string): string[] {
  const kit = kitOf(characterId);
  const own = kit.filter((k) => k.role !== 'epiphany');
  const attackNames = new Set(kit.filter((k) => k.category === 'CARD_ATK' && k.name).map((k) => k.name!.toLowerCase()));
  const label = (k: KitCard) => cardLabel(k);
  const seen = new Set<string>();
  const list = (pick: (k: KitCard) => string | null) => own.map(pick).filter((s): s is string => !!s && !seen.has(s) && !!seen.add(s));
  const zero = list((k) => (k.category === 'CARD_ATK' && k.cost === 0 && k.role !== 'split' ? `${label(k)} costs 0` : null));
  const makes = list((k) => {
    const m = /\b(Create|Proc)\s+(\d+)\s+(.+?)(?:\s+card\(s\))?(?:\s+in\s|\s*\/|$)/i.exec(k.text);
    if (m && attackNames.has(m[3].trim().toLowerCase())) return `${label(k)} ${m[1].toLowerCase() === 'create' ? 'creates' : 'procs'} ${m[2]} ${m[3].trim()}`;
    const gave = (k.gives ?? []).map((id) => kit.find((x) => x.id === id)).find((x) => x?.category === 'CARD_ATK');
    return gave ? `${label(k)} creates ${label(gave)}` : null;
  });
  const returns = list((k) => {
    const m = /\bmove\s+(?:all\s+)?(.+?)\s+from\b[^/]*to hand/i.exec(k.text);
    if (m && attackNames.has(m[1].trim().toLowerCase())) return `${label(k)} moves ${m[1].trim()} back to hand`;
    return k.category === 'CARD_ATK' && /move\b[^/]*\bto hand/i.test(k.text) && !/\bmove\s+(all\s+)?[A-Z]/.test(k.text) ? `${label(k)} returns to hand` : null;
  });
  return [...zero, ...makes, ...returns];
}

/** 5.0.139 (1.3): the play-style sentence for a count trigger on Attack Cards, or '' when the kit has none of these cards. The estimate itself does not change. */
function attackPlayStyle(c: AdvisorCharacter, gain: KitGain): string {
  if (!gain.attackRhythm) return '';
  const ex = attackPlayExamples(c.id).slice(0, 3);
  return ex.length ? ` ${c.name} plays many Attack Cards (${ex.join(', ')}), so this relic triggers often.` : '';
}

/** The newest Chaos world number among a piece's worlds; 0 for a General piece. */
const recency = (i: RelicItem) => isGeneralRelic(i) ? 0 : Math.max(0, ...(i.chaosWorlds ?? []).map(chaosWorldNumber));

/**
 * 5.0.139: may this piece be a damage dealer's regular pick? A piece the estimate has no number for (`noEstimate`) may not, unless the deciding line
 * is a Save Data theme match (the owner's play-style rule: Sereniel's Save Data builds around Vulnerable, so Shield of Repentance stays her armor pick).
 * Every other piece keeps its existing rule (a ranked gain, or a card / talent / attribute / keyword match).
 */
export const canBeRegularPick = (v: RelicVerdict): boolean => !v.noEstimate || !!v.themed;

/** The estimated gain in tenths of a percent (the rank compares it rounded to 0.1). */
const gainTenths = (v: RelicVerdict) => Math.round((v.gain?.gain ?? 0) * 10);
/** A piece that can trigger for the wearer: not a "no" and not a piece whose every effect needs something the kit never does. */
const canTrigger = (v: RelicVerdict) => v.fit !== 'no' && !v.gain?.neverTriggers;

/**
 * Damage dealers (5.0.138): pieces that can trigger come first, by estimated gain on the character's build; a card-type or attribute match
 * only breaks ties (the owner: "+18% Attack" outranks a piece that matches a card type but adds little). Pieces that cannot trigger stay last.
 */
export const compareDps = (a: RelicVerdict, b: RelicVerdict) =>
  Number(canTrigger(b)) - Number(canTrigger(a)) ||
  // Top-ranked players' usage only breaks a tie of the estimated gain (never overrides the math).
  (canTrigger(a) ? gainTenths(b) - gainTenths(a) || usageTie(a, b) : 0) ||
  compareSupport(a, b);

/**
 * the owner, 2026-12-10: a support's pieces rank by what they give the team: fit, then team damage (valued on its usual partners; sizes in the same ~10% bucket (fixed bucket edges) count as equal
 * so a newer Chaos world wins a near tie), then the newer world, then AP / draw for the team, then team survival, then the wearer's own Shield / Heal estimate.
 * Only verdicts that carry the support values use this order; a damage dealer's comparison keeps the old keys.
 */
/** The share of a character's top-ranked players wearing the piece; 0 without enough players (a tiny sample says nothing). */
const usageShare = (v: RelicVerdict) => (v.usage && v.usage.players >= MIN_USAGE_PLAYERS ? v.usage.used / v.usage.players : 0);
/** Negative when `a` is worn by more of the top-ranked players: a tie-break only. */
const usageTie = (a: RelicVerdict, b: RelicVerdict) => Math.round((usageShare(b) - usageShare(a)) * 1000);
const damageBucket = (v: number) => (v <= 0 ? -1e9 : Math.round(Math.log(v) / Math.log(1.1)));
const compareTeam = (a: RelicVerdict, b: RelicVerdict) =>
  FIT_RANK[b.fit] - FIT_RANK[a.fit] ||
  damageBucket(b.team!.teamDamage) - damageBucket(a.team!.teamDamage) ||
  // Inside the same team-damage bucket the top-ranked players' usage goes first, then the newer world wins the near tie (the same ~10% bucket, fixed bucket edges);
  // two pieces with no team damage are not such a tie (AP / draw, survival and the wearer's Shield / Heal decide first).
  (a.team!.teamDamage > 0 && b.team!.teamDamage > 0 ? usageTie(a, b) || recency(b.item) - recency(a.item) : 0) ||
  Math.round((b.team!.enabler - a.team!.enabler) * 10) ||
  Math.round((b.team!.teamSurvival - a.team!.teamSurvival) * 10) ||
  // The wearer's own Shield / Heal: a Save Data theme match (a Heal-themed support's heal piece, 1.6) still goes before the size of the estimate.
  b.basis - a.basis ||
  Number(!!b.themed) - Number(!!a.themed) ||
  Math.round(((b.gain?.gain ?? 0) - (a.gain?.gain ?? 0)) * 10) ||
  Math.round((b.team!.own - a.team!.own) * 10) ||
  recency(b.item) - recency(a.item) ||
  b.lines.filter((l) => l.fit === b.fit).length - a.lines.filter((l) => l.fit === a.fit).length ||
  RARITY_RANK[b.item.rarity] - RARITY_RANK[a.item.rarity] ||
  a.item.id.localeCompare(b.item.id);

export const compareSupport = (a: RelicVerdict, b: RelicVerdict) =>
  (a.team && b.team ? compareTeam(a, b) : 0) ||
  FIT_RANK[b.fit] - FIT_RANK[a.fit] ||
  b.basis - a.basis ||
  // 1.6: a piece whose deciding line is a Save Data theme match (a Heal-themed support's heal piece) goes before one without.
  Number(!!b.themed) - Number(!!a.themed) ||
  Math.round(((b.gain?.gain ?? 0) - (a.gain?.gain ?? 0)) * 10) ||
  // the owner 2026-11-30: best piece wins; on a tie of fit, basis and estimated gain a newer Chaos world's piece goes first, General last.
  recency(b.item) - recency(a.item) ||
  b.lines.filter((l) => l.fit === b.fit).length - a.lines.filter((l) => l.fit === a.fit).length ||
  RARITY_RANK[b.item.rarity] - RARITY_RANK[a.item.rarity] ||
  a.item.id.localeCompare(b.item.id);

export interface AdviseOptions {
  /** Pieces another combatant already uses. A piece that does not stack is skipped (its alternatives are offered); others stay. */
  taken?: ReadonlySet<string>;
  pool?: RelicItem[];
  /** 5.0.136: which Chaos world's pool to use when `pool` is not given (see RelicChaosChoice); default the newest. */
  chaos?: string | null;
  /** 1.5: used by the roster pick helpers (relicPicksByPiece) to build each character; adviseRelics reads it from the character. */
  countWeakness?: boolean;
  /** The roster pick helpers: the epiphany the player chose per base card, by character. */
  epiphanyOf?: (characterId: string) => Record<string, number> | undefined;
}

/** The live season's pool: the pieces it lists as new, never Sortie pieces (they cannot be acquired). No longer the default (5.0.136). */
export function seasonPool(season: string = LIVE_SEASON): RelicItem[] {
  return relicData.items.filter((i) => i.newInSeason === season && !i.sortieOnly && !i.jointOnly);
}

/** The Chaos choice stored in Settings.relicChaos: 'newest' | 'all' | a Chaos world id. */
export type RelicChaosChoice = string;

/** 'all', or one Chaos world id; anything else (unset, 'newest', a world the data no longer has) is the newest world. */
export function resolveRelicChaos(choice: string | null | undefined): string | 'all' {
  if (choice === 'all') return 'all';
  if (choice && CHAOS_WORLDS.includes(choice)) return choice;
  return NEWEST_CHAOS ?? 'all';
}

const poolCache = new Map<string, RelicItem[]>();

/**
 * 5.0.136 (the owner): the pieces the suggestions choose from. One Chaos world: its pieces plus the General pieces (not tied to one Chaos world).
 * 'all': every Chaos world's pieces plus General. Sortie pieces and the tutorial pieces are never in it.
 */
export function relicPool(choice?: string | null): RelicItem[] {
  const w = resolveRelicChaos(choice);
  const hit = poolCache.get(w);
  if (hit) return hit;
  // Filter before ranking so unavailable pieces cannot displace a pick or an alternative.
  const items = relicData.items.filter((i) => !i.sortieOnly && !i.jointOnly && isRelicListed(i) && !hasUnknownChaosSource(i));
  const pool = w === 'all'
    ? items
    : [...new Set([...items.filter((i) => i.chaosWorlds?.includes(w)), ...items.filter(isGeneralRelic)])];
  poolCache.set(w, pool);
  return pool;
}

/** "Celestial Bulwark + General", or "All Chaos worlds + General". */
export function relicPoolLabel(choice?: string | null): string {
  const w = resolveRelicChaos(choice);
  return w === 'all' ? 'All Chaos worlds + General' : `${chaosWorldName(w)} + General`;
}

/** The character's own build for a piece's slot; any other slot's build when that slot is missing (all slots share the same gear); null only with no build at all. */
export function slotBuild(c: Pick<AdvisorCharacter, 'build'>, slot: RelicSlot): AdvisorBuildInput | null {
  const b = c.build;
  return b?.[slot] ?? (b ? Object.values(b).find(Boolean) ?? null : null);
}

/** Pick and alternatives per slot (R7 ranking, R8 alternatives, R9 pieces that do not stack). */
export function adviseRelics(c: AdvisorCharacter, opts: AdviseOptions = {}): SlotAdvice[] {
  if (opts.pool || resolveRelicChaos(opts.chaos) !== 'all') return adviseInPool(c, opts, opts.pool ?? relicPool(opts.chaos));
  // 5.0.140 (the owner): "All Chaos worlds" is the best single world per character. A Save Data holds relics from one Chaos run, so a set of suggestions never mixes
  // two worlds. Best = (1) the higher sum of the regular picks' gain as shown (round1), then (2) most regular picks, (3) most in-game picks, (4) the newer world.
  let best: { world: string; slots: SlotAdvice[]; regular: number; sum: number; pinned: number } | null = null;
  for (const world of CHAOS_WORLDS) {
    const slots = adviseInPool(c, opts, relicPool(world));
    const regulars = slots.filter((x) => x.pick && !x.pick.fallback);
    const regular = regulars.length;
    // 2026-12-12 (the owner): damage first. The world whose regular picks add the most total estimated damage gain wins; an in-game pick (IN_GAME_PICKS) counts with the
    // estimate's best gain, so it never moves the choice. Regular-pick count, then in-game picks, only break a tie in that gain.
    const sum = round1(regulars.reduce((t, x) => t + (x.estimateGain ?? x.pick!.gain?.gain ?? 0), 0));
    const pinned = regulars.filter((x) => isInGamePick(c.id, x.slot, x.pick!.item.id)).length;
    const better = !best || sum > best.sum || (sum === best.sum && (regular > best.regular || (regular === best.regular && (pinned > best.pinned || (pinned === best.pinned && chaosWorldNumber(world) > chaosWorldNumber(best.world))))));
    if (better) best = { world, slots, regular, sum, pinned };
  }
  return best ? best.slots.map((x) => ({ ...x, world: best!.world })) : adviseInPool(c, opts, relicPool('all'));
}

function adviseInPool(c: AdvisorCharacter, opts: AdviseOptions, pool: RelicItem[]): SlotAdvice[] {
  const compare = c.role === 'dps' ? compareDps : compareSupport;
  const bySlot = RELIC_SLOTS.map((slot) => ({
    slot,
    all: pool.filter((item) => item.slot === slot).map((item) => judgeRelic(item, c)).sort(compare),
  }));
  // Exclusive groups: one drop per encounter, and (the owner's tester 2026-12-12) only one Unique (mythic) piece equipped at a time.
  const groupsOf = (v: RelicVerdict | null): string[] => {
    if (!v) return [];
    const out: string[] = [];
    if (v.item.obtain?.exclusiveDropGroup) out.push(v.item.obtain.exclusiveDropGroup);
    if (v.item.rarity === 'unique') out.push('#unique-equipped');
    return out;
  };
  const advise = (allowed: ReadonlyMap<string, RelicSlot>) => bySlot.map(({ slot, all }) =>
    adviseSlot(c, opts, slot, all, (v) => groupsOf(v).every((group) => !allowed.has(group) || allowed.get(group) === slot)),
  );

  // Keep the best legal combination. Only branch when two or more current picks contend for a drop.
  function resolve(allowed: ReadonlyMap<string, RelicSlot>): SlotAdvice[] {
    const slots = advise(allowed);
    const groups = new Map<string, RelicSlot[]>();
    for (const { slot, pick } of slots) {
      for (const group of groupsOf(pick)) groups.set(group, [...(groups.get(group) ?? []), slot]);
    }
    for (const [group, contenders] of groups) {
      if (contenders.length < 2) continue;
      return bySlot
        .filter(({ all }) => all.some((v) => groupsOf(v).includes(group)))
        .map(({ slot }) => resolve(new Map(allowed).set(group, slot)))
        .reduce((best, candidate) => compareBuilds(candidate, best) < 0 ? candidate : best);
    }
    // An alternative must also be compatible with the picks in the other slots.
    const occupied = new Map([...groups].map(([group, [slot]]) => [group, slot]));
    return occupied.size ? advise(new Map([...allowed, ...occupied])) : slots;
  }

  function compareBuilds(a: SlotAdvice[], b: SlotAdvice[]): number {
    const picks = (slots: SlotAdvice[]) => slots.flatMap(({ pick }) => pick ? [pick] : []);
    const aPicks = picks(a);
    const bPicks = picks(b);
    const regular = (v: RelicVerdict) => !v.fallback;
    const total = (verdicts: RelicVerdict[]) => verdicts.reduce((sum, pick) =>
      sum + (regular(pick) ? gainTenths(pick) : 0), 0);
    const difference = bPicks.length - aPicks.length ||
      bPicks.filter(regular).length - aPicks.filter(regular).length ||
      (c.role === 'dps' ? total(bPicks) - total(aPicks) : 0);
    if (difference) return difference;
    aPicks.sort(compare);
    bPicks.sort(compare);
    for (const [index, pick] of aPicks.entries()) {
      const difference = compare(pick, bPicks[index]);
      if (difference) return difference;
    }
    return 0;
  }

  return resolve(new Map());
}

function adviseSlot(
  c: AdvisorCharacter, opts: AdviseOptions, slot: RelicSlot, all: RelicVerdict[], allowed: (v: RelicVerdict) => boolean,
): SlotAdvice {
  const usable = all.filter((v) => allowed(v) && !(v.noStack && opts.taken?.has(v.item.id)));
  // A damage dealer also takes a piece whose text match is unknown when the estimate says it helps (gain above 0.0).
  // 5.0.139 (the owner's rule): a piece the hit estimate has no number for (damage of its own, a debuff applier, a card the estimate does not use) is never a regular pick
  // for a damage dealer unless the game's Save Data themes name its kind of play (see `canBeRegularPick`).
  const wearer = (v: RelicVerdict) => canBeRegularPick(v) && (v.fit === 'fits' || v.fit === 'partial' || (c.isSupport && v.fit === 'team') || (c.role === 'dps' && v.fit === 'unknown' && canTrigger(v) && gainTenths(v) > 0));
  const estimated = usable.find(wearer) ?? null;
  const inGame = IN_GAME_PICKS[`${c.id}|${slot}`];
  const pinned = inGame ? usable.find((v) => v.item.id === inGame.relic && wearer(v)) : undefined;
  const regular = pinned ? { ...pinned, reasons: [...pinned.reasons, inGame!.note] } : estimated;
  const estimateGain = pinned && estimated ? estimated.gain?.gain : undefined;
  const hasEstimate = pickHasEstimate;
  // The pieces another combatant already has (they do not stack): the panel's "already has" boxes list them, whatever the alternatives show.
  const held = all.filter((v) => v.noStack && !!opts.taken?.has(v.item.id));
  // 5.0.139 (1.5): "Fits if met" pieces that beat the pick when their condition is met: shallow copies with the comparison (a cached verdict is never changed).
  // Only for a damage dealer and only for pieces whose rounded if-met gain is above 0 (F3). Against a regular pick that has an estimate only the pieces that beat it
  // are listed. With no pick, a fallback or a pick without an estimate all of them are listed; they are compared only with a pick that has a number on the same
  // scale (a fallback that is itself a "Fits if met" piece), else `pickGain` is null.
  const situationalFor = (pick: RelicVerdict | null): RelicVerdict[] => {
    if (c.role !== 'dps') return [];
    const compared = !!pick && !pick.fallback && hasEstimate(pick);
    const ifPick = !!pick && pick.fallback && pick.fit === 'if' && round1(pick.gain?.ifMet?.gain ?? 0) > 0 ? pick.gain!.ifMet!.gain : null;
    const pickGain = compared ? pick!.gain!.gain : ifPick;
    return usable
      .filter((v) => v.fit === 'if' && v.gain?.ifMet && round1(v.gain.ifMet.gain) > 0 && v.item.id !== pick?.item.id)
      .map((v): RelicVerdict => ({ ...v, ifCompare: { pickName: pick?.item.name ?? null, pickGain, ifGain: v.gain!.ifMet!.gain, better: pickGain === null ? true : round1(v.gain!.ifMet!.gain) > round1(pickGain) } }))
      .filter((v) => !compared || v.ifCompare!.better)
      .sort((a, b) => b.ifCompare!.ifGain - a.ifCompare!.ifGain || compareSupport(a, b))
      .slice(0, MAX_SITUATIONAL);
  };
  // Alternatives come from the usable list: a piece another combatant has (it does not stack) takes none of the places.
  if (regular) {
    const pickGain = regular.gain?.gain ?? 0;
    // 1.6: a damage dealer's alternative that fits but adds less says so (a copy: cached verdicts are never changed).
    const withPick = (v: RelicVerdict): RelicVerdict =>
      {
        if (!(c.role === 'dps' && hasEstimate(regular) && (v.fit === 'fits' || v.fit === 'partial') && v.gain && !v.noEstimate && round1(pickGain) > round1(v.gain.gain))) return v;
        // 2026-12-12 (item 11): the line compares both pieces at their peak (condition met, stacks at max, PEAK_AP) and, where both know the hit, in absolute damage
        // (never in relative percent, which a low-AP baseline inflates: Heart of the Jewel). When the peak says the alternative is not behind, the line is not shown.
        const pk = regular.gain!;
        const abs = pk.peakDamage !== undefined && v.gain.peakDamage !== undefined && !!pk.baseHit && !!v.gain.baseHit && !!pk.card && !!v.gain.card && cardLabel(pk.card) === cardLabel(v.gain.card);
        const pickPeak = pk.peak ?? pk.gain;
        const vPeak = v.gain.peak ?? v.gain.gain;
        const ahead = abs ? Math.round(pk.peakDamage!) > Math.round(v.gain.peakDamage!) : round1(pickPeak) > round1(vPeak);
        if (!ahead) return v;
        return { ...v, vsPick: { pickName: regular.item.name, pickGain: pickPeak, gain: vPeak, ...(abs ? { pickDamage: pk.peakDamage, damage: v.gain.peakDamage } : {}), ...(pk.card ? { card: cardLabel(pk.card) } : {}), ...(v.gain.card ? { altCard: cardLabel(v.gain.card) } : {}), sameCard: !!pk.card && !!v.gain.card && cardLabel(pk.card) === cardLabel(v.gain.card), pickKit: pk } };
      };
    // Damage of its own that the estimate does not count may follow in the alternatives of a slot whose pick has an estimate (it ranks after every estimated piece).
    const alt = (v: RelicVerdict) => wearer(v) || (c.role === 'dps' && hasEstimate(regular) && v.noEstimate === 'own' && v.fit === 'fits');
    return { slot, pick: regular, ...(estimateGain !== undefined ? { estimateGain } : {}), alternatives: usable.filter((v) => v.item.id !== regular.item.id && alt(v)).slice(0, MAX_ALTERNATIVES).map(withPick), situational: situationalFor(regular), noGoodFit: false, held };
  }
  // 1.7: no regular pick: the best marked fallback (indirect damage help first, then survivability), and the next ones of the same tier.
  const tier = (test: (v: RelicVerdict) => string | null) => usable.map((v) => ({ v, note: test(v) })).filter((x): x is { v: RelicVerdict; note: string } => x.note !== null);
  let indirect = tier((v) => indirectHelp(v, c));
  // 5.0.139: a damage dealer's tier 1 order: damage of its own with a reachable trigger, then "Fits if met" pieces with a number (best if-met gain first), then debuff appliers.
  const ifNumber = (x: { v: RelicVerdict }) => (x.v.fit === 'if' ? round1(x.v.gain?.ifMet?.gain ?? 0) : 0);
  const isOwn = (x: { v: RelicVerdict }) => x.v.noEstimate === 'own' && x.v.fit === 'fits';
  if (c.role === 'dps') {
    const own = indirect.filter(isOwn);
    const ifs = indirect.filter((x) => !isOwn(x) && ifNumber(x) > 0).sort((a, b) => ifNumber(b) - ifNumber(a));
    indirect = [...own, ...ifs, ...indirect.filter((x) => !isOwn(x) && ifNumber(x) <= 0)];
  }
  const found = indirect.length ? indirect : tier((v) => survivalHelp(v, c));
  if (!found.length) return { slot, pick: null, alternatives: [], situational: situationalFor(null), noGoodFit: true, held };
  const kind: 'indirect' | 'survival' = indirect.length ? 'indirect' : 'survival';
  const mark = (x: { v: RelicVerdict; note: string }): RelicVerdict => ({ ...x.v, fallback: kind, fallbackChip: c.role === 'support' ? 'Fallback' : isOwn(x) ? (x.v.ownFixed ? 'Fixed Damage' : 'Own damage') : 'Utility pick', fallbackNote: x.note });
  // Alternatives are acceptable picks only: a damage dealer's list never holds a "Fits if met", utility or "no" piece.
  const rest = found.slice(1).filter((x) => c.role !== 'dps' || (x.v.fit !== 'if' && x.v.fit !== 'utility' && x.v.fit !== 'no'));
  const first = mark(found[0]);
  return { slot, pick: first, alternatives: rest.slice(0, MAX_ALTERNATIVES).map(mark), situational: situationalFor(first), noGoodFit: false, held };
}

/** The slot's pick has an estimate (a ranked gain of at least 0.05): only then is it compared with anything on the same scale; also the fold's title. */
export const pickHasEstimate = (v: RelicVerdict | null): boolean => !!v && !v.fallback && (v.gain?.gain ?? 0) >= 0.05;

/** A number as the panel shows it (one decimal): comparisons use this, never the raw value (rule 5). */
export const round1 = (n: number) => Number(n.toFixed(1));
/** 5.0.139 (1.5): the most "Better in some fights" pieces listed per slot. */
export const MAX_SITUATIONAL = 3;

/** 1.7: the most alternatives listed per slot (only pieces that would be accepted as a pick). */
export const MAX_ALTERNATIVES = 5;

/** The effect targets that are plainly enemies (a "selected" or "triggered" target is not provably one). */
const ENEMY_TARGETS = new Set(['TARGET_UNIT_ALL_ENEMY', 'TARGET_UNIT_HIT_ENEMY', 'TARGET_UNIT_RAN_ENEMY', 'TARGET_UNIT_ATTACK_ENEMY_ALL', 'TARGET_UNIT_ALL_RAN_ENEMY']);

/**
 * 1.7: the debuffs a piece APPLIES to enemies, from its effects data: a `status` effect aimed at enemies whose status (relic-keywords.json) raises
 * the damage enemies take (Vulnerable), deals damage of its own (Agony, Mark...) or lowers their Damage Amount / Shield Gain (Weaken, Impair).
 * A line that only REQUIRES a status on the target ("against targets in a Vulnerable state") is not an applier. `note` carries the line's own
 * condition and frequency ("enemies that have Shield (once per battle)").
 */
export function enemyDebuffs(item: RelicItem): { names: string[]; where: string } {
  const names: string[] = [];
  let where = '';
  for (const e of item.effects ?? []) {
    if (e.kind !== 'status' || !e.status || !ENEMY_TARGETS.has(e.target)) continue;
    const s = statusInfo(e.status);
    if (!s) continue;
    const weakens = (s.damageTaken ?? 0) > 0 || /^Decrease (Damage Amount|Shield Gain)/i.test(s.text);
    const hurts = s.parts.some((p) => p.value > 0) && !/When taking Damage/i.test(s.text);
    if (!weakens && !hurts) continue;
    if (names.includes(s.name)) continue;
    names.push(s.name);
    if (names.length > 1) continue;
    // The line that states it (by the status name), for the condition and frequency.
    const line = item.lines.find((l) => l.text.toLowerCase().includes(s.name.toLowerCase())) ?? (item.lines.length === 1 ? item.lines[0] : undefined);
    const text = line?.text ?? '';
    const who = /\b(?:to|on)\s+(?:all\s+)?(enem\w*[^,(]*)/i.exec(text)?.[1].trim() ?? 'enemies';
    const when = /^(when|whenever|if)\b/i.test(text) ? text.split(',')[0].trim().replace(/^./, (ch) => ch.toLowerCase()) : '';
    const f = /^(\d+)\s+per\s+(\w+)/i.exec(e.frequency ?? line?.frequency ?? '');
    const freq = f ? (Number(f[1]) === 1 ? `once per ${f[2]}` : `${f[1]} times per ${f[2]}`) : '';
    where = `${who}${when ? `, ${when}` : ''}${freq ? ` (${freq})` : ''}`;
  }
  return { names, where };
}

const upTo = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);

/** Tier 1: a piece that cannot trigger or is not for this kit never counts; one that applies a debuff to enemies or adds damage the ranking does not count does. */
function indirectHelp(v: RelicVerdict, c: AdvisorCharacter): string | null {
  if (v.gain?.neverTriggers || v.fit === 'team') return null;
  if (v.fit === 'no' && v.lines.some((l) => l.fit === 'no' && l.rule !== 'role')) return null;
  // 5.0.139: damage of its own that the estimate does not count (Fixed Damage, Mark, Agony ...) is the first fallback.
  if (c.role === 'dps' && v.noEstimate === 'own' && v.fit === 'fits' && v.ownEffect) {
    return v.ownFixed
      ? `Nothing in this pool adds to every one of ${c.name}'s hits; this relic deals separate damage (about ${v.ownFixed.amount.toLocaleString('en-US')}, ${v.ownFixed.percent}% of one ${v.ownFixed.card} hit).`
      : `Nothing in this pool adds to every one of ${c.name}'s hits; this relic deals separate damage that the hit estimate does not count.`;
  }
  // 5.0.139 (1.5): a "Fits if met" piece with a number names its condition.
  if (c.role === 'dps' && v.fit === 'if' && v.gain?.ifMet && round1(v.gain.ifMet.gain) > 0) {
    return `Nothing in this pool adds to ${c.name}'s damage in every fight; this relic adds about ${num(v.gain.ifMet.gain)}% more damage ${whenPhrase(v.gain.ifMet.conditions)}${ifStacksText(v.gain.ifMet)}.`;
  }
  const debuffs = enemyDebuffs(v.item);
  const lead = c.role === 'support' ? `Nothing in this pool matches ${c.name}'s support job` : `Nothing in this pool adds to ${c.name}'s damage directly`;
  if (debuffs.names.length) return `${lead}; this piece applies ${upTo(debuffs.names)} to ${debuffs.where}, which can help.`;
  // Situational damage: a damage or crit line the ranking leaves out (it depends on the enemy or the fight), including a line that only
  // requires a status on the target ("against targets in a Vulnerable state").
  if (c.role === 'dps' && v.fit !== 'no' && v.item.lines.some((l) => personalDamageLine(l) && !survivalOnlyLine(l) && l.scope !== 'team') && (v.lines.some((l) => l.rule === 'R5') || v.gain?.notes.some((n) => n.startsWith(NOT_IN_ESTIMATE)))) {
    return `${lead}; this piece adds damage that depends on the enemy or the fight, which can help.`;
  }
  return null;
}

/** Tier 2: a piece that keeps the wearer standing (the 1.6 survival lines). */
function survivalHelp(v: RelicVerdict, c: AdvisorCharacter): string | null {
  if (v.gain?.neverTriggers || v.fit === 'team') return null;
  if (v.lines.some((l) => l.fit === 'no' && l.rule !== 'role')) return null;
  if (!v.item.lines.some((l) => survivalOnlyLine(l))) return null;
  return `${c.role === 'support' ? `Nothing in this pool matches ${c.name}'s support job` : `Nothing in this pool adds to ${c.name}'s damage`}; this piece keeps ${c.name} standing.`;
}

/**
 * Build the advisor's view of a combatant from the generated play data, the game's recommended stats and the build's role
 * (`buildRole`, from buildRoleOf). Without a build role the old guess is used and said so: no Crit in the game's recommended stats,
 * no Crit tag, and not a Striker.
 */
export function advisorCharacter(characterId: string, validStats: string[] | null, buildRole: string | null = null, build: AdvisorBuilds | null = null, countWeakness = false, epiphanies?: Record<string, number>): AdvisorCharacter | null {
  const p: CharacterPlay | null = characterPlay(characterId);
  if (!p) return null;
  const crit = (validStats ?? []).some((s) => s === 'critRate' || s === 'critDmg');
  const tagCri = p.relicTags.some((t) => t.tag === 'cri');
  const guess = validStats !== null && validStats.length > 0 && !crit && !tagCri && p.class !== 'striker';
  const role: RelicRole = buildRole ? (buildRole === 'support' ? 'support' : 'dps') : guess ? 'support' : 'dps';
  return { id: characterId, name: p.name, attribute: p.attribute, cards: p.cards, relicTags: p.relicTags.map((t) => t.tag), role, roleSource: buildRole ? 'build' : 'guess', isSupport: role === 'support', validStats: validStats ?? [], build, countWeakness, epiphanies };
}

/** The role of the character's build: the active build profile, else the first recommended one (the same choice the optimizer makes). */
export function buildRoleOf(
  gd: { profilesByCharacter: Record<string, { id: string; role: string; defaultObjective?: string }[] | undefined> },
  account: { characters: Record<string, { activeProfileId?: string | null; playStyle?: string } | undefined>; customProfiles: { id: string; characterId: string; role: string; defaultObjective?: string }[] } | null,
  characterId: string,
): string | null {
  const profiles = [...(gd.profilesByCharacter[characterId] ?? []), ...(account?.customProfiles.filter((p) => p.characterId === characterId) ?? [])];
  const active = profiles.find((p) => p.id === account?.characters[characterId]?.activeProfileId) ?? profiles[0];
  // The play style decides for a built-in build (game round: Maribell's Shelter Strike and Magna's counterattack are damage routes, Wolves' Dome and Vulnerable support ones).
  const builtIn = !!active && (gd.profilesByCharacter[characterId] ?? []).some((p) => p.id === active.id);
  const styleRole = builtIn ? styleRelicRole(characterId, account?.characters[characterId]?.playStyle) ?? styleGoalRole(characterId, account?.characters[characterId]?.playStyle) : null;
  if (styleRole) return styleRole === 'support' ? 'support' : 'dps-atk';
  // A build whose goal is the Shield / Heal value is judged as a support build for relics, as it always was (Adelheid); Maribell's shield-scaling damage route joins it (game round C9).
  return active?.defaultObjective === 'shield' ? 'support' : active?.role ?? null;
}

/**
 * For each piece of the chosen pool, the combatants whose advice picks it (a pick in any slot), by name. Used by the Relics page ("Suggested for").
 * `validStatsOf` gives a combatant's recommended sub-stats (game data), or null when unknown.
 */
export function relicPicksByPiece(validStatsOf: (characterId: string) => string[] | null, opts: AdviseOptions = {}, roleOf: (characterId: string) => string | null = () => null, buildOf: (characterId: string) => AdvisorBuilds | null = () => null): Map<string, string[]> {
  return relicPickSplit(validStatsOf, opts, roleOf, buildOf).picks;
}

/** 1.7: the same, with the regular picks ("Suggested for") and the marked fallback picks ("Fallback for") kept apart. */
export function relicPickSplit(validStatsOf: (characterId: string) => string[] | null, opts: AdviseOptions = {}, roleOf: (characterId: string) => string | null = () => null, buildOf: (characterId: string) => AdvisorBuilds | null = () => null): { picks: Map<string, string[]>; fallbacks: Map<string, string[]> } {
  const picks = new Map<string, string[]>();
  const fallbacks = new Map<string, string[]>();
  for (const id of Object.keys(allCharacterPlay())) {
    const c = advisorCharacter(id, validStatsOf(id), roleOf(id), buildOf(id), !!opts.countWeakness, opts.epiphanyOf?.(id));
    if (!c) continue;
    for (const slot of adviseRelics(c, opts)) {
      if (!slot.pick) continue;
      const into = slot.pick.fallback ? fallbacks : picks;
      into.set(slot.pick.item.id, [...(into.get(slot.pick.item.id) ?? []), c.name]);
    }
  }
  return { picks, fallbacks };
}
