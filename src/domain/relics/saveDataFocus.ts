import cardsJson from '@data/game/character-cards.json';
import { damageParts, kitOf, type KitCard } from './kit';
import { relicData } from './relics';

/**
 * The game's Save Data "specialized" items (type GOODS, the shop ones) say which cards and which kind of play a character is built around
 * ("[Shadow Dagger]-specialized", "[Opening Found] Extra Attack-specialized", "Agony Infliction-specialized"). The relics inside those items are
 * generic and are NOT used as recommendations; only the card names and themes are (5.0.138, Phase 1b). Display and ranking aid only.
 */
export interface SaveDataFocus {
  /** Focus cards matched by exact name (after trimming) in the character's kit, unique, in Save Data order. */
  cards: KitCard[];
  /** The words after the card name up to "-specialized" ("Extra Attack", "Morale Gain", "Draw and AP"); also whole-title themes without a card. */
  themes: string[];
  /** Card names in brackets that no kit card has, so a data change surfaces. */
  unmatched: string[];
}

const gameIds = new Map<string, string>(Object.entries((cardsJson as unknown as { characters: Record<string, { gameId: string }> }).characters).map(([id, c]) => [String(c.gameId), id]));
const memo = new Map<string, SaveDataFocus>();

/** One title: its bracketed card names and its theme words. */
export function parseSaveDataTitle(title: string): { names: string[]; theme: string } {
  let t = title.trim().replace(/\s*Save Data$/i, '').replace(/-specialized$/i, '').trim();
  const names: string[] = [];
  for (;;) {
    const m = /^\[([^\]]+)\]\s*/.exec(t);
    if (!m) break;
    names.push(m[1].trim());
    t = t.slice(m[0].length);
  }
  return { names, theme: t.trim() };
}

/** Typographic apostrophes read as plain ones ("Wolves’ Dome"); nothing else is loosened. */
const plain = (s: string) => s.trim().replace(/[‘’]/g, "'");

/** The kit card with this exact name (a base card before an epiphany that carries the same name, e.g. "Flicker Blade (Unbound)"). */
const cardNamed = (kit: KitCard[], name: string) => {
  const same = kit.filter((c) => c.name !== null && plain(c.name) === plain(name));
  return same.find((c) => c.role !== 'epiphany') ?? same[0];
};

export function saveDataFocus(characterId: string): SaveDataFocus {
  const hit = memo.get(characterId);
  if (hit) return hit;
  const kit = kitOf(characterId);
  const out: SaveDataFocus = { cards: [], themes: [], unmatched: [] };
  for (const item of relicData.saveData) {
    if (item.type !== 'GOODS' || gameIds.get(String(item.characterId)) !== characterId) continue;
    const { names, theme } = parseSaveDataTitle(item.title);
    for (const n of names) {
      const card = cardNamed(kit, n);
      if (card) {
        if (!out.cards.includes(card)) out.cards.push(card);
      } else if (!out.unmatched.includes(n)) out.unmatched.push(n);
    }
    if (theme && !out.themes.includes(theme)) out.themes.push(theme);
  }
  memo.set(characterId, out);
  return out;
}

/** The focus cards that deal damage that scales with stats (the cards a damage dealer's relic estimate is averaged over). */
const extraMemo = new Map<string, KitCard | null>();

/**
 * Round 5b (the owner 2026-12-12, Selena): when the Save Data names an "Extra Attack" theme, the kit's follow-up hit (Mark damage, Coordinated Attack)
 * is part of the damage the game builds around. Those hits are stored as conditional status damage, which `damageParts` skips, so this returns
 * one stand-in card: the base card (not an epiphany) with the largest Extra Attack part, that part counted as a normal Extra Attack hit. Its id
 * is its own, so no chosen epiphany replaces it. Null when the theme is absent or the kit has no such hit.
 */
export function extraAttackFocusCard(characterId: string): KitCard | null {
  if (extraMemo.has(characterId)) return extraMemo.get(characterId)!;
  let out: KitCard | null = null;
  if (saveDataFocus(characterId).themes.some((t) => /extra attack/i.test(t))) {
    let bestValue = 0;
    for (const c of kitOf(characterId)) {
      if (c.role === 'epiphany') continue;
      for (const e of c.effects) {
        if (e.kind !== 'damage' || !e.extra || e.fixed || e.dot || e.valueType !== 'VALUE_COMMON' || e.value <= bestValue) continue;
        bestValue = e.value;
        // Only the Extra Attack limit may reach it: no cost, type, talent or Basic flag of the host card (review 5b).
        out = { ...c, id: `${c.id}#extra`, name: `${c.name ?? 'Follow-up'} (Extra Attack)`, cost: -1, category: 'EXTRA_ATTACK', talents: [], basic: false, effects: [{ ...e, status: false, conditional: false }] };
      }
    }
  }
  extraMemo.set(characterId, out);
  return out;
}

export const damagingFocusCards = (characterId: string): KitCard[] => {
  const cards = saveDataFocus(characterId).cards.filter((c) => damageParts(c).length > 0);
  const extra = extraAttackFocusCard(characterId);
  // Only when no focus card already carries an Extra Attack part of its own (that card already counts the theme).
  if (extra && !cards.some((c) => damageParts(c).some((e) => e.extra))) cards.push(extra);
  return cards;
};
