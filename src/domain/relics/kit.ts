import cardsJson from '@data/game/character-cards.json';

/**
 * Each character's cards with the game's own numbers (5.0.127, the owner: "every character's kit must drive the relic estimate").
 * Data from scripts/data-extraction/import_character_cards.py; see the vault note "CZN - Prep Research for 5.0.127 2026-11-27".
 * Display data only: nothing here changes a score or an optimizer result.
 */
export interface CardEffect {
  kind: 'damage' | 'shield' | 'heal' | 'recover' | 'damageAmountPerX' | 'damageAmountSelf' | 'draw' | 'discard';
  /** Card % (100 = 100%); for draw / discard the count. */
  value: number;
  valueType: string;
  hits?: number;
  /** The hit count depends on the fight (not a plain number). */
  hitsVary?: boolean;
  /** Defense-Based Damage. */
  def?: boolean;
  /** Extra Attack. */
  extra?: boolean;
  /** Damage over time. */
  dot?: boolean;
  /** Fixed Damage (not scaled by stats). */
  fixed?: boolean;
  leechShield?: number;
  /** The effect has a condition of its own (counted as met). */
  conditional?: boolean;
  /** X-cost: the value is multiplied by X (Khalipe's Absolute Protection). */
  perX?: boolean;
  /** X-cost: the effect happens X + hitsX times (Fei's Soulfire Dance: X+1 hits). */
  hitsX?: number;
  /** Comes from a status the card applies (an Extra Attack, a DoT tick, a later shield), not from the card's own hit. */
  status?: boolean;
}

export type CardRole = 'start' | 'unique' | 'ego' | 'epiphany' | 'split' | 'created';

export interface KitCard {
  id: string;
  name: string | null;
  role: CardRole;
  /** For an epiphany: its base card; for a split card: the card it splits from. */
  of: string | null;
  epiphany: number | null;
  /** -1 = X-cost (spends all AP). */
  cost: number;
  category: string;
  rarity: string;
  talents: string[];
  effects: CardEffect[];
  /** The card's game text with its numbers filled in (the old wording the math reads). */
  text: string;
  /** The game's current wording when it differs from `text`; the screen shows it (the owner, 2026-12-01). */
  gameText?: string;
  /** The game's target for the card (TARGET_ALL_MONSTER = an All-Target card). */
  target?: string;
  /** The card's art: public/game/cards/<art>.webp (5.0.128; epiphanies share their base card's art). */
  art?: string | null;
  /** Created / split cards: the kit cards (or epiphanies) that make it (5.0.128). */
  from?: string[];
  /** A Basic card (the game's SORT_START), for "Basic Attack Cards" pieces (5.0.131). */
  basic?: boolean;
  /** A card without numbers of its own that puts these designed cards in hand (5.0.130; Friends from Fairy Tales' Doggie / Teddy). */
  gives?: string[];
}

/** A card's name, an epiphany as "<base card>, Epiphany N" (review 5.0.130: Sereniel's Shining Core creates epiphany cards). */
export function cardName(kit: KitCard[], c: KitCard): string {
  if (c.role !== 'epiphany') return cardLabel(c);
  const base = c.of ? kit.find((k) => k.id === c.of) : undefined;
  return `${base ? cardLabel(base) : 'a card'}, Epiphany ${c.epiphany}`;
}

/** Does a card have a number of its own (damage, Shield, Heal, Recover)? */
export const hasNumbers = (c: KitCard) => c.effects.some((e) => !e.status && (e.kind === 'damage' || e.kind === 'shield' || e.kind === 'heal' || e.kind === 'recover'));

/**
 * Every card of the kit for the card picker (5.0.130, the owner: "do you have ALL cards listed for ALL characters"): starting, unique, Ego, created
 * and split cards (not the epiphanies, which are picked per card). Identical copies show once with their count (Fairy's Protection x2).
 */
export function pickerCards(kit: KitCard[]): { card: KitCard; copies: number }[] {
  const out: { card: KitCard; copies: number }[] = [];
  const at = new Map<string, number>();
  for (const c of kit) {
    if (c.role === 'epiphany') continue;
    const key = `${c.role === 'start' || c.role === 'unique' ? 'base' : c.role}|${c.name}|${c.text}|${JSON.stringify(c.effects)}`;
    const i = at.get(key);
    if (i !== undefined) { out[i].copies++; continue; }
    at.set(key, out.length);
    out.push({ card: c, copies: 1 });
  }
  return out;
}

/** The card the estimate uses for a picked card: a split choice without numbers stands for the card it gives (Doggie -> the created Doggie). */
export function estimateCardOf(kit: KitCard[], card: KitCard): KitCard {
  if (card.role === 'split' && !hasNumbers(card) && card.gives?.length) return kit.find((c) => c.id === card.gives![0]) ?? card;
  return card;
}

/** One short line of what a card does, for the picker: "Damage + Shield", "Draw", "creates Magnum Shot +3", "No damage, Shield or Heal". */
export function cardSummary(kit: KitCard[], c: KitCard): string {
  const own = c.effects.filter((e) => !e.status);
  const kinds: string[] = [];
  const add = (s: string) => { if (!kinds.includes(s)) kinds.push(s); };
  // Review 5.0.130: a card whose damage / Shield / Heal works through a status it applies says so (Tressa's Curse, Amir's Iron Skin).
  const through = new Set(c.effects.filter((e) => e.status && (e.kind === 'damage' || e.kind === 'shield' || e.kind === 'heal' || e.kind === 'recover')).map((e) => (e.kind === 'damage' ? 'Damage' : e.kind === 'shield' ? 'Shield' : 'Heal')));
  for (const e of own) {
    if (e.kind === 'damage') add(e.extra ? 'Extra Attack' : e.dot ? 'Damage over time' : e.fixed ? 'Fixed Damage' : e.def ? 'Defense-Based Damage' : 'Damage');
    else if (e.kind === 'shield') add('Shield');
    else if (e.kind === 'heal') add('Heal');
    else if (e.kind === 'recover') add('Recover');
    else if (e.kind === 'draw') add('Draw');
    else if (e.kind === 'discard') add('Discard');
  }
  // A card that offers a choice of split cards (Friends from Fairy Tales: Doggie or Teddy).
  const choices = [...new Set(kit.filter((x) => x.role === 'split' && x.of === c.id).map(cardLabel))];
  if (choices.length > 1) add(`choice: ${choices.join(' or ')}`);
  const given = (c.gives ?? []).map((id) => kit.find((k) => k.id === id)).filter((k): k is KitCard => !!k);
  if (given.length) {
    const target = estimateCardOf(kit, c);
    add(target !== c ? `gives ${cardName(kit, target)}` : `creates ${cardName(kit, given[0])}${given.length > 1 ? ` +${given.length - 1}` : ''}`);
  }
  for (const t of through) add(`${t} through a status`);
  return kinds.join(' + ') || 'No damage, Shield or Heal';
}

interface CardsDoc {
  characters: Record<string, { gameId: string; name: string; cards: KitCard[] }>;
}

const doc = cardsJson as unknown as CardsDoc;

/** The game's AP per turn (constant_metagame battle_base_energy = 3): the default AP of an X-cost card. */
export const BASE_AP = 3;
/**
 * 2026-12-12 (the owner, item 10): the AP an X-cost card is estimated at when no AP is chosen: the same number in Suggested relics and in the Relics compare
 * tray (whose AP input still lets the player change it). Peak, not the turn's 3 AP, so a relic that adds to X is not judged on an AP nobody plays X at.
 */
export const PEAK_AP = 9;

export function kitOf(characterId: string): KitCard[] {
  return doc.characters[characterId]?.cards ?? [];
}

export const isX = (c: KitCard) => c.cost === -1;

/** The card's own damage parts that scale with stats (Fixed Damage is not). */
export const damageParts = (c: KitCard) => c.effects.filter((e) => e.kind === 'damage' && !e.fixed && !e.status && (e.valueType === 'VALUE_COMMON' || e.valueType === 'VALUE_X_COST_MULTIPLY'));

/** Total card % of a card's scaling damage (each part x its hits). */
export const cardDamagePct = (c: KitCard) => damageParts(c).filter((e) => !e.extra && !e.dot).reduce((s, e) => s + e.value * (e.hitsX !== undefined ? BASE_AP + e.hitsX : e.hits ?? 1) * (e.perX ? BASE_AP : 1), 0);

/** The base cards of the kit: 4 starting, 4 unique, the Ego card. */
export const baseCards = (kit: KitCard[]) => kit.filter((c) => c.role === 'start' || c.role === 'unique' || c.role === 'ego');

/**
 * The main card (the owner, 2026-11-27): the highest damage among the 4 starting and 4 unique cards, not the Ego card. Null for a kit with no
 * damage card at all.
 */
export function mainCard(kit: KitCard[]): KitCard | null {
  let best: KitCard | null = null;
  for (const c of kit) {
    if (c.role !== 'start' && c.role !== 'unique') continue;
    if (cardDamagePct(c) > (best ? cardDamagePct(best) : 0)) best = c;
  }
  return best;
}

/**
 * The cards offered in the card picker: every card that deals scaling damage (base, Ego, split and created cards), main card first.
 * 5.0.128: Extra Attack and DoT cards too (Veronica's Ballistas, Hilde's Homing Arrows, Olga's End of the Line were missing); cards the game
 * defines twice with the same name, text and numbers are listed once (Orlea's Swiftie ★★★, Heidemarie's Effulgent Blade).
 */
export function damageCards(kit: KitCard[]): KitCard[] {
  const main = mainCard(kit);
  const seen = new Set<string>();
  const list = kit.filter((c) => {
    if (c.role === 'epiphany' || damageParts(c).length === 0) return false;
    const key = `${c.name}|${c.text}|${JSON.stringify(c.effects)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return main ? [main, ...list.filter((c) => c.id !== main.id)] : list;
}

/** The epiphanies of a base card (1-5), in order. */
export const epiphaniesOf = (kit: KitCard[], baseId: string) => kit.filter((c) => c.role === 'epiphany' && c.of === baseId).sort((a, b) => (a.epiphany ?? 0) - (b.epiphany ?? 0));

/** The card actually used: the base card or the chosen epiphany of it (0 or missing = base). */
export function withEpiphany(kit: KitCard[], card: KitCard, epiphany: number | undefined): KitCard {
  if (!epiphany) return card;
  return epiphaniesOf(kit, card.id).find((c) => c.epiphany === epiphany) ?? card;
}

export const cardLabel = (c: KitCard) => c.name ?? (c.epiphany ? `Epiphany ${c.epiphany}` : c.id);

/**
 * Where a created or split card comes from, for the card picker (5.0.128): "from Firing Preparation, Epiphany 2". A split card names the card
 * it splits from; a created card the maker whose text names it (several cards can create a Ballista), else its first maker; "created in
 * battle" when no kit card makes it directly (Cassius's Quest upgrades). Null for base and Ego cards.
 */
export function madeBy(kit: KitCard[], card: KitCard): string | null {
  if (card.role !== 'created' && card.role !== 'split') return null;
  const byId = new Map(kit.map((c) => [c.id, c]));
  const name = (id: string) => {
    const c = byId.get(id);
    if (!c) return null;
    if (c.role === 'epiphany') {
      const base = c.of ? byId.get(c.of) : undefined;
      return `${base ? cardLabel(base) : 'a card'}, Epiphany ${c.epiphany}`;
    }
    return cardLabel(c);
  };
  if (card.role === 'split') return card.of && name(card.of) ? `split from ${name(card.of)}` : 'split card';
  const makers = (card.from ?? []).filter((id) => byId.has(id));
  if (!makers.length) return 'created in battle';
  const named = card.name ? makers.find((id) => byId.get(id)!.text.includes(card.name!)) : undefined;
  return `from ${name(named ?? makers[0])}`;
}

/** What a character's kit can do, read from its card effects (for the relic trigger checks). */
export interface KitAbilities {
  heals: boolean;
  shields: boolean;
  power: boolean;
  skill: boolean;
  attack: boolean;
  xCost: boolean;
  exhaust: boolean;
  discard: boolean;
  draw: boolean;
  /** A card gives AP ("Gain 1 AP", "Gain 1% AP", a split segment "1 AP"). */
  ap: boolean;
  extra: boolean;
  dot: boolean;
  /** The card that shows each ability, for the reason text ("Happy Ending heals"). */
  by: Partial<Record<Exclude<keyof KitAbilities, 'by'>, string>>;
}

/**
 * A card text that gives AP: "Gain 1 AP" (Anika, Blazebell), "Gain 1% AP" (Rei's Final Shadow, written with a %) or a split-card segment "Heal 50% / 1 AP"
 * (Tiphera, segments separated by " / "). "decrease AP by 1", "When AP is 0", "for each AP consumed" and "When AP is gained" do not match.
 * Characters with it (rip 12012026): anika, blazebell, mika, rei, tiphera.
 */
const AP_GAIN = /(?:^|\/\s*|\bGain\s+)\d+%?\s*AP\b/i;

/**
 * What the kit can do: every card except unchosen epiphanies (base, Ego, split and created cards, with the statuses they apply), plus the
 * extra cards in use (the picked card and the saved epiphanies). Review 5.0.127: Orlea's shield and Chizuru's heal come from created / split cards.
 */
export function kitAbilities(kit: KitCard[], extra: KitCard[] = []): KitAbilities {
  // Split cards of an epiphany count only when that epiphany is in use (review 5.0.127).
  const inUse = new Set(extra.map((c) => c.id));
  const cards = [...kit.filter((c) => c.role !== 'epiphany' && !(c.role === 'split' && c.of?.includes('_rsp') && !inUse.has(c.of))), ...extra];
  const by: KitAbilities['by'] = {};
  const has = (key: Exclude<keyof KitAbilities, 'by'>, test: (c: KitCard) => boolean) => {
    const c = cards.find(test);
    if (c) by[key] = cardLabel(c);
    return !!c;
  };
  return {
    heals: has('heals', (c) => c.effects.some((e) => e.kind === 'heal' || e.kind === 'recover')),
    shields: has('shields', (c) => c.effects.some((e) => e.kind === 'shield' || !!e.leechShield)),
    power: has('power', (c) => c.category === 'CARD_POWER'),
    skill: has('skill', (c) => c.category === 'CARD_SKILL'),
    attack: has('attack', (c) => c.category === 'CARD_ATK'),
    xCost: has('xCost', isX),
    exhaust: has('exhaust', (c) => c.talents.some((t) => t.startsWith('TALENT_EXHAUST'))),
    discard: has('discard', (c) => c.effects.some((e) => e.kind === 'discard')),
    draw: has('draw', (c) => c.effects.some((e) => e.kind === 'draw')),
    ap: has('ap', (c) => AP_GAIN.test(c.text)),
    extra: has('extra', (c) => c.effects.some((e) => e.kind === 'damage' && !!e.extra)),
    dot: has('dot', (c) => c.effects.some((e) => e.kind === 'damage' && !!e.dot)),
    by,
  };
}

/**
 * The epiphany cards the player actually chose (`chosen`: base card id -> epiphany number); none chosen = no epiphany card. kitAbilities reads the
 * split cards of an epiphany (_rsp) only when that epiphany is in this list, so a chosen epiphany brings its split cards and an unchosen one does not.
 */
export function chosenEpiphanyCards(kit: KitCard[], chosen?: Record<string, number>): KitCard[] {
  if (!chosen) return [];
  return kit.filter((c) => c.role === 'epiphany' && !!c.of && !!chosen[c.of] && chosen[c.of] === c.epiphany);
}

/** The kit's best card for a row: the highest shield or heal %, or the Extra Attack / DoT damage part. */
export function bestCardFor(kit: KitCard[], kind: 'shield' | 'heal'): { card: KitCard; value: number } | null {
  // Like the main card, the Ego card counts only when no starting or unique card has the effect.
  const pick = (cards: KitCard[]) => {
    let best: { card: KitCard; value: number } | null = null;
    for (const c of cards) {
      for (const e of c.effects) {
        if (e.kind === kind && !e.status && e.valueType === 'VALUE_COMMON' && (!best || e.value > best.value)) best = { card: c, value: e.value };
      }
    }
    return best;
  };
  const base = baseCards(kit);
  return pick(base.filter((c) => c.role !== 'ego')) ?? pick(base);
}

export function bestDamagePart(kit: KitCard[], flag: 'extra' | 'dot'): { card: KitCard; value: number; def: boolean } | null {
  let best: { card: KitCard; value: number; def: boolean } | null = null;
  for (const c of kit) {
    if (c.role === 'epiphany') continue;
    for (const e of c.effects) {
      if (e.kind === 'damage' && e[flag] && e.valueType === 'VALUE_COMMON' && !e.fixed) {
        const v = e.value * (e.hits ?? 1);
        if (!best || v > best.value) best = { card: c, value: v, def: !!e.def };
      }
    }
  }
  return best;
}
