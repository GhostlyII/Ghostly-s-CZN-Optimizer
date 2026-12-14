import playJson from '@data/game/character-play.json';

/**
 * How the game itself describes each combatant's play style (scripts/data-extraction/import_character_play.py, 2026-11-22).
 * Bind, Light, Dark, Exhaust, Retain and so on are card TALENTS (card.talent), not words in the card text.
 * Display data for the Relics advisor: nothing here changes a score or an optimizer result.
 */
export interface PlayCard {
  id: string;
  name: string;
  cost: string;
  category: string;
  talents: string[];
  keywords: string[];
  text: string;
}

export interface CharacterPlay {
  gameId: string;
  name: string;
  class: string;
  attribute: string;
  guide: string;
  specialty: string;
  relicTags: { tag: string; value: number | null }[];
  talents: Record<string, number>;
  cards: PlayCard[];
  saveData: { title: string; text: string }[];
}

const play = playJson as unknown as { meta: { rip: string; characters: number; note: string }; characters: Record<string, CharacterPlay> };

export const characterPlayMeta = play.meta;

export function characterPlay(characterId: string): CharacterPlay | null {
  return play.characters[characterId] ?? null;
}

export function allCharacterPlay(): Record<string, CharacterPlay> {
  return play.characters;
}

/** The game's relic tag names, spelled as a reader would (the game's own spellings such as "bulllet" are kept in the data). */
export const RELIC_TAG_LABEL: Record<string, string> = {
  cri: 'Crit',
  draw: 'Draw',
  discard: 'Discard',
  heal: 'Heal',
  exhaust: 'Exhaust',
  lowcost: 'Low-cost cards',
  highcost: 'High-cost cards',
  basic: 'Basic cards',
  create: 'Create cards',
  retain: 'Retain',
  shield: 'Shield',
  counter: 'Counterattack',
  allatk: 'All-target attacks',
  multiatk: 'Multi-hit attacks',
  addatk: 'Extra attacks',
  bullet: 'Bullet cards',
  bulllet: 'Bullet cards',
  break: 'Break',
  mark: 'Mark',
  ap: 'AP',
  pain: 'Pain',
  weak: 'Weakness',
  powercard: 'Power cards',
  initiate: 'Initiate',
  initate: 'Initiate',
  inspire: 'Inspire',
  abnormal: 'Abnormal status',
  public: 'General',
  ac: 'Action count',
  x: 'X cost',
};

export const TALENT_LABEL: Record<string, string> = {
  TALENT_BIND: 'Bind',
  TALENT_LIGHT_DARK: 'Light/Dark',
  TALENT_LIGHT: 'Light',
  TALENT_DARK: 'Dark',
  TALENT_EXHAUST: 'Exhaust',
  TALENT_RETAIN: 'Retain',
  TALENT_INNATE: 'Innate',
  TALENT_ETHEREAL: 'Ethereal',
  TALENT_ORIGIN: 'Origin',
  TALENT_UNPLAYABLE: 'Unplayable',
};
