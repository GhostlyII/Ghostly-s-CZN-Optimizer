import charactersJson from '@data/game/characters.json';
import type { SaveDataRelic, StatId } from '../types';
import { qualifyShare, whenOf } from './damageEstimate';
import { cardLabel, kitAbilities, kitOf, mainCard, withEpiphany, type KitCard } from './kit';
import { basicLineIdle, limitWords } from './cardLimits';
import { checkCondition, MET_CONDITIONS } from './relicConditions';
import { relicData, type RelicEffect, type RelicItem } from './relics';
import { relicLineKey, type RelicLineCfg } from './relicLineCfg';
import { installRelicCombat } from '../calc/stats';
import { damagingFocusCards, saveDataFocus } from './saveDataFocus';
import { countsBeforeCombat } from './saveData';

/**
 * 5.0.141: relics count in combat. The relics a character has chosen (Save Data or by hand) add their in-combat stat lines to the In combat
 * layer; this file is the ONE place that decides how each line counts (relicLineState) and its default.
 *
 * Kinds of a stat line (Crit Chance, Crit DMG, Damage Amount, Attack / Defense / Max HP %):
 *  - before: no condition, no card limit, no stacks -> already counted Before combat (saveData.ts countsBeforeCombat); not listed here.
 *  - cards: no condition (or one the fight meets anyway, relicConditions MET_CONDITIONS), maybe a card limit, no stacks -> counted In combat
 *    automatically, at the share of the character's Save Data focus cards the limit reaches.
 *  - stacks: the piece has a stack maximum -> value x stacks (0..max). Default: the maximum when the character's own kit makes a card with
 *    one of the piece's stack talents (Rossweisse's Sword Tassel has Bind), else 0.
 *  - condition: any other condition (or a chance, a limit per turn, a condition in the text) -> off until ticked.
 * A line the kit can never reach (relicConditions) is listed with its reason and never counted.
 */
export type RelicLineKind = 'before' | 'cards' | 'stacks' | 'condition';
export type RelicLineStat = 'critRate' | 'critDmg' | 'damageAmount' | 'atkPct' | 'defPct' | 'hpPct';

// The settings types and the tiny helpers live in relicLineCfg.ts (the optimizer worker imports those without this heavy resolver).
export { relicCfgOf, relicLineKey, type RelicLineCfg, type RelicLineSetting } from './relicLineCfg';

const STAT_OF: Partial<Record<RelicEffect['kind'], RelicLineStat>> = { critRate: 'critRate', critDmg: 'critDmg', damageAmount: 'damageAmount', atkPct: 'atkPct', defPct: 'defPct', hpPct: 'hpPct' };
export const RELIC_LINE_STAT_LABEL: Record<RelicLineStat, string> = { critRate: 'Crit Chance', critDmg: 'Crit DMG', damageAmount: 'Damage Amount', atkPct: 'Attack', defPct: 'Defense', hpPct: 'Max HP' };
const EGO: Record<string, string> = { passion: 'RED', order: 'GREEN', justice: 'BLUE', instinct: 'ORANGE', void: 'PURPLE' };
const TALENT_WORD = (t: string) => t.replace(/^TALENT_/, '').toLowerCase().split('_').map((w) => w.replace(/^\w/, (m) => m.toUpperCase())).join(' ');

const characters = (charactersJson as unknown as { characters: { id: string; name: string; attribute: string }[] }).characters;
const characterOf = (id: string) => characters.find((c) => c.id === id);

/** The cards a relic's card limit is checked on: the damaging cards the game's Save Data builds around, else the main card. */
function limitCards(characterId: string, epiphanies?: Record<string, number>): KitCard[] {
  const kit = kitOf(characterId);
  // The epiphany the player chose per base card counts, exactly as the relic estimate does (kitGain.ts): a card limit is checked against that version.
  const eff = (c: KitCard): KitCard => (epiphanies?.[c.id] ? withEpiphany(kit, c, epiphanies[c.id]) : c);
  // 1.0 (the owner, 2026-12-06): a focus card whose damage is not a plain stat-scaled hit (Tenebria's Rhythm: Arpeggio, a card-amount multiply) still deals damage, so a card
  // limit (Basic only) is checked on it; `damagingFocusCards` stays the estimate's list (it feeds damage %), this only widens which cards a limit is checked on.
  const focus = damagingFocusCards(characterId);
  const reach = focus.length ? focus : saveDataFocus(characterId).cards.filter((c) => c.effects.some((e) => e.kind === 'damage' && !e.status));
  if (reach.length) return reach.map(eff);
  const main = mainCard(kit);
  return main ? [eff(main)] : [];
}

/** Does the kit make (create or split into) a card with one of these talents? "Rossweisse's Sword Tassel (Bind)". */
export function kitMakesStackCard(characterId: string, talents: string[]): { card: KitCard; talent: string } | null {
  if (!talents.length) return null;
  for (const c of kitOf(characterId)) {
    if (c.role !== 'created' && c.role !== 'split') continue;
    const t = talents.find((x) => c.talents.includes(x));
    if (t) return { card: c, talent: t };
  }
  return null;
}

export interface RelicLineState {
  key: string;
  relicId: string;
  relicName: string;
  effectIndex: number;
  kind: RelicLineKind;
  stat: RelicLineStat;
  /** The effect's own value (per stack for a stacking line). */
  value: number;
  /** Stack maximum (stacking lines), else null. */
  maxStacks: number | null;
  /** The stack count that counts now (1 for a line without stacks). */
  stacks: number;
  defaultStacks: number;
  /** The kit's reason for the default ("Rossweisse's kit makes Sword Tassel (Bind)"), or why it is 0. */
  stackNote: string;
  on: boolean;
  defaultOn: boolean;
  /** Share of the focus cards the card limit reaches (1 without a limit). */
  share: number;
  /** The card limit in words ("Justice Attack cards"), '' without one. */
  cardsText: string;
  /** Which cards reach / miss the limit, one short sentence ("Flicker Blade qualifies"), '' without a limit. */
  qualifyText: string;
  /** Why it is not counted ("Rossweisse doesn't innately ..."); undefined when it counts or is switched off. */
  never?: string;
  /** Counted in the scores now. */
  counted: boolean;
  /** Percent points counted now (value x stacks x share, or 0). */
  amount: number;
  /** Percent points at full stacks with every condition met (Fully buffed), 0 for a line the kit can never reach. */
  fullAmount: number;
  /** "+10% Crit Chance", "+3% Crit DMG per stack". */
  effectText: string;
  /** The situation the piece's text names for a condition line ("When ... "), or null. */
  when: string | null;
}

/**
 * How one effect of a piece counts for a character (null when the effect is not a combat stat line or already counts Before combat). The
 * only place that decides defaults: nothing saved = the defaults below.
 */
export function relicLineState(characterId: string, item: RelicItem, effectIndex: number, cfg?: RelicLineCfg): RelicLineState | null {
  const e = item.effects?.[effectIndex];
  if (!e) return null;
  const stat = STAT_OF[e.kind];
  if (!stat) return null;
  // A number that depends on the fight (cards in hand, targets) or on the enemy count is not a flat bonus: not counted, as in the estimate.
  if (e.perEnemy || e.valueType !== 'VALUE_COMMON') return null;
  if (countsBeforeCombat(item, e)) return null;
  const maxStacks = e.maxStacks && e.maxStacks > 0 ? e.maxStacks : null;
  const c0 = e.cards;
  const limited = !!c0 && !!(c0.types.length || c0.talents.length || c0.egoTypes.length || c0.basicOnly || c0.extraOnly || c0.minCost !== undefined || c0.maxCost !== undefined);
  const conditioned =
    !!e.chance || !!e.once || !!e.frequency ||
    (!!e.condition && !MET_CONDITIONS.has(e.condition)) ||
    // No condition id: the text decides (Proof of Love's "when attacking a target that has already acted"); a stat the Before combat rule
    // refused for another reason is also treated as conditional.
    (!e.condition && (whenOf(item, e) !== null || (stat !== 'damageAmount' && !limited)));
  const kind: RelicLineKind = maxStacks ? 'stacks' : conditioned ? 'condition' : 'cards';
  const ch = characterOf(characterId);
  const name = ch?.name ?? characterId;
  const kit = kitOf(characterId);
  const key = relicLineKey(item.id, effectIndex);
  const saved = cfg?.relicLines?.[key];
  const full = !!cfg?.fullyBuffed;

  // Which of the character's cards the limit reaches.
  // the owner 2026-12-05: a Basic-only line reaches nothing for a kit whose only Basic attacks are its starting ones (the same rule as the estimate).
  const sh = basicLineIdle(item, e, kit)
    ? { share: 0, ok: [] as KitCard[], why: `only the starting Basic Attack cards; none of ${name}'s other cards are Basic` }
    : qualifyShare(e, limitCards(characterId, cfg?.epiphanies), EGO[ch?.attribute ?? ''] ?? '');
  const cardsText = limited ? limitCardsText(e) : '';
  const qualifyText = !cardsText
    ? ''
    : sh.share <= 0
      ? `${name}'s focus cards do not qualify (${sh.why ?? 'only for certain cards'})`
      : `${sh.ok.map((c) => cardLabel(c)).slice(0, 3).join(', ')}${sh.ok.length > 3 ? ` +${sh.ok.length - 3}` : ''} ${sh.ok.length === 1 ? 'qualifies' : 'qualify'}${sh.share < 1 ? ` (${Math.round(sh.share * 100)}% of ${name}'s focus cards)` : ''}`;

  // Reachable by the kit? (a trigger the character's own cards can never cause)
  const main = mainCard(kit);
  const ctx = { name, abilities: kitAbilities(kit, [...(main ? [main] : []), ...kit.filter((c) => c.role === 'epiphany')]), kit };
  const check = checkCondition(e.condition, ctx);
  const never = !check.met ? (check.reason ?? 'this relic needs a trigger the kit does not have') : sh.share <= 0 ? qualifyText /* already names the reason once: "... do not qualify (why)" */ : undefined;

  // Stacks.
  const made = maxStacks ? kitMakesStackCard(characterId, item.stackTalents ?? []) : null;
  const defaultStacks = maxStacks ? (made ? maxStacks : 0) : 1;
  const stackNote = !maxStacks
    ? ''
    : made
      ? `max: ${name}'s kit makes ${made.card.name ?? 'a card'} (${TALENT_WORD(made.talent)})`
      : `0: ${name}'s kit makes no ${(item.stackTalents ?? []).map(TALENT_WORD).join(' / ') || 'stacking'} card`;
  const stacks = !maxStacks ? 1 : full ? maxStacks : Math.max(0, Math.min(maxStacks, Math.round(saved?.stacks ?? defaultStacks)));
  const defaultOn = kind !== 'condition';
  const on = kind === 'condition' ? full || !!saved?.on : true;
  const counted = !never && on && stacks > 0;
  const perStack = maxStacks ? ' per stack' : '';
  const effectText = `${e.value > 0 ? '+' : ''}${e.value}% ${RELIC_LINE_STAT_LABEL[stat]}${perStack}`;
  return {
    key, relicId: item.id, relicName: item.name, effectIndex, kind, stat, value: e.value, maxStacks, stacks, defaultStacks, stackNote,
    on, defaultOn, share: sh.share, cardsText, qualifyText, never, counted,
    amount: counted ? e.value * stacks * sh.share : 0,
    fullAmount: never ? 0 : e.value * (maxStacks ?? 1) * sh.share,
    effectText,
    when: kind === 'condition' ? whenOf(item, e) : null,
  };
}

/** "Justice Attack cards", from the effect's own card limit. */
function limitCardsText(e: RelicEffect): string {
  const c = e.cards!;
  const colour: Record<string, string> = { RED: 'Passion', GREEN: 'Order', BLUE: 'Justice', ORANGE: 'Instinct', PURPLE: 'Void' };
  const words = limitWords({ ...c, egoTypes: [] });
  const ego = c.egoTypes.map((x) => colour[x] ?? x).join('/');
  return ego ? `${ego} ${words}` : words;
}

export interface RelicCombatLine extends RelicLineState {
  star: number;
}

/** Every in-combat stat line of the chosen relics (not the lines that already count Before combat), in the relics' order. */
export function relicCombatLines(characterId: string, relics: SaveDataRelic[], cfg?: RelicLineCfg, data = relicData): RelicCombatLine[] {
  const out: RelicCombatLine[] = [];
  for (const r of relics) {
    const item = data.items.find((i) => i.id === r.id);
    if (!item?.effects) continue;
    item.effects.forEach((_, i) => {
      const s = relicLineState(characterId, item, i, cfg);
      if (s) out.push({ ...s, star: r.star });
    });
  }
  return out;
}

/** The sums the scores use: stat points per stat (as the StatId the gear vector uses) and the Damage Amount percent. */
export function relicCombatTotals(lines: RelicCombatLine[]): { stats: Partial<Record<StatId, number>>; damageAmount: number } {
  const stats: Partial<Record<StatId, number>> = {};
  let damageAmount = 0;
  for (const l of lines) {
    if (!l.counted) continue;
    if (l.stat === 'damageAmount') damageAmount += l.amount;
    else stats[l.stat] = (stats[l.stat] ?? 0) + l.amount;
  }
  return { stats, damageAmount };
}

/** Stack words for texts: the stack talent's name ("Bind"), else "stack". */
export const stackWord = (item: RelicItem): string => (item.stackTalents?.length ? TALENT_WORD(item.stackTalents[0]) : '');

// prepareCharacter (stats.ts) reaches this resolver through a hook, so the optimizer worker (which only evaluates prepared characters) does not bundle
// the kit data and the damage estimate. Every module that prepares a character with relics imports this file, which installs it.
installRelicCombat({ lines: relicCombatLines, totals: relicCombatTotals });
