import type { RelicEffect, RelicItem } from './relics';

/**
 * Card limits of a piece's effects (5.0.138): an effect can reach only some of the character's cards (a card type, a talent, an attribute, a
 * cost, "Basic" cards or Extra Attacks). The advisor's fit and the kit estimate both use the same limit, so they never disagree (RFS-17's
 * "+10% Critical Chance of Attack Cards with cost 0" is for kits that have a 0-cost Attack card only).
 */
export type CardLimit = NonNullable<RelicEffect['cards']>;

/** A card as the limit sees it: its type, talents, cost (-1 = X-cost), whether it is a Basic card and whether it deals an Extra Attack. */
export interface LimitCard {
  category: string;
  talents: string[];
  cost: number;
  basic?: boolean;
  extra?: boolean;
}

/** Limits beyond type / talent / attribute: a cost, Basic cards, Extra Attacks. */
export const hasExtraLimit = (c: CardLimit | undefined): c is CardLimit => !!c && (c.minCost !== undefined || c.maxCost !== undefined || !!c.extraOnly || !!c.basicOnly);

/**
 * the owner 2026-12-05: "Basic Attack Cards" are the starting basics plus cards the kit itself makes Basic (Tenebria's Rhythm cards); created cards are
 * Signature cards. A Chaos piece's Basic-only line gives a kit whose only Basic attacks are its starting ones nothing: only the piece's stats count.
 * Sortie pieces keep the plain card check (out of scope). The estimate (kitGain) and the Optimizer's line state (relicCombat) both ask this.
 */
export function basicLineIdle(item: RelicItem, e: RelicEffect, kit: { basic?: boolean; category: string; role: string }[]): boolean {
  return !!e.cards?.basicOnly && !item.sortieOnly && !kit.some((c) => c.basic && c.category === 'CARD_ATK' && c.role !== 'start' && c.role !== 'epiphany');
}

/** The effects of a piece that carry a card limit of the extra kind (cost, Basic, Extra Attack). */
export const limitedEffects = (item: RelicItem): RelicEffect[] => (item.effects ?? []).filter((e) => hasExtraLimit(e.cards));

/**
 * Does the card meet the cost / Basic / Extra Attack part of the limit? An X-cost card (cost -1) never meets a fixed cost limit: the game
 * spends all AP on it, so its cost is not a number the limit can compare.
 */
export function meetsExtraLimit(l: CardLimit, card: LimitCard): boolean {
  if (l.minCost !== undefined || l.maxCost !== undefined) {
    if (card.cost < 0) return false;
    if (l.minCost !== undefined && card.cost < l.minCost) return false;
    if (l.maxCost !== undefined && card.cost > l.maxCost) return false;
  }
  if (l.basicOnly && !card.basic) return false;
  if (l.extraOnly && !card.extra) return false;
  return true;
}

/** "with cost 0", "with cost 2 or less", "with cost 3 or more"; "" when the limit has no cost. */
export function costPhrase(l: CardLimit): string {
  if (l.minCost !== undefined && l.minCost === l.maxCost) return `with cost ${l.minCost}`;
  if (l.maxCost !== undefined && l.minCost !== undefined && l.minCost > 0) return `with cost ${l.minCost} to ${l.maxCost}`;
  if (l.maxCost !== undefined) return `with cost ${l.maxCost} or less`;
  if (l.minCost !== undefined) return `with cost ${l.minCost} or more`;
  return '';
}

const TYPE_WORD: Record<string, string> = { CARD_ATK: 'Attack', CARD_SKILL: 'Skill', CARD_POWER: 'Upgrade' };
const talentWord = (t: string) => (t === 'TALENT_ORIGIN' ? 'Unique' : t.replace(/^TALENT_/, '').toLowerCase().split('_').map((w) => w.replace(/^\w/, (m) => m.toUpperCase())).join(' '));

/** The cards a limit names, in words: "Attack cards with cost 0", "Basic Bind Attack cards", "Extra Attack cards". */
export function limitWords(l: CardLimit): string {
  const type = l.types.map((t) => TYPE_WORD[t] ?? t).join('/');
  const parts = [l.basicOnly ? 'Basic' : '', l.talents.map(talentWord).join(' + '), l.extraOnly ? 'Extra Attack' : '', type].filter(Boolean);
  const cards = `${parts.length ? `${parts.join(' ')} ` : ''}cards`;
  const cost = costPhrase(l);
  return cost ? `${cards} ${cost}` : cards;
}

/** "Tressa has no Attack cards with cost 0." */
export const noCardsText = (name: string, l: CardLimit): string => `${name} has no ${limitWords(l)}.`;
