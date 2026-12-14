import type { GameData } from '../gameData';

/**
 * What the damage and support model leaves out for a character (the owner, 2026-11-20): a plain, factual note shown in the
 * Optimizer so nobody reads a score as more than it is. From the 2026-11-04 audit of every character's build (Potential 7
 * effects without a kit component, card-specific effects, kit details the model approximates). This only describes
 * the model: no score, weight or default changes because of it.
 */
const THRESHOLD = 'a Potential 7 bonus that applies once a stat reaches a threshold is not added to the score';
const CARDS = 'a Potential 7 effect tied to specific cards is not scored (it depends on the deck)';

const NOTES: Record<string, string[]> = {
  beryl: [`${THRESHOLD} (Crit DMG 230)`],
  lucas: [`${THRESHOLD} (Crit DMG 240)`],
  luke: [`${THRESHOLD} (crit)`],
  haru: [`${THRESHOLD} (ATK)`],
  chizuru: [`${THRESHOLD} (ATK)`],
  yuki: [`${THRESHOLD} (ATK)`],
  maribell: [`${THRESHOLD} (HP 800)`],
  khalipe: [`${THRESHOLD} (ATK/DEF)`],
  mika: [THRESHOLD],
  rei: [THRESHOLD],
  amir: [CARDS],
  cassius: [CARDS],
  narja: [CARDS],
  nia: [CARDS],
  orlea: [CARDS, 'her ATK-or-DEF activation is represented by one DEF goal'],
  tiphera: [CARDS, 'her team Crit DMG buff (300 DEF) is not a default goal and is not scored'],
  'mei-lin': ['her Weakness effect is not supported'],
  veronica: ['one Extra component stands for all Ballista variants (Enhanced crit, Piercing, Reload and counts are not told apart)'],
  hugo: ['Hunt timing and teammate card streams are not modeled; the 90% Extra share is an estimate'],
  rossweisse: ['her deck is assumed at Ego E0; choosing a higher Ego does not change the score'],
  arabella: ['damage over time uses a fixed share of her damage'],
  olga: ['damage over time uses a fixed share of her damage'],
  tressa: ['damage over time uses a fixed share of her damage'],
};

/** Notes for one character; with guide priorities (supports) the support value itself is also named. */
export function modelCoverageNotes(gd: Pick<GameData, 'characterById'>, characterId: string, basis: 'kit' | 'guide'): string[] {
  const notes = [...(NOTES[characterId] ?? [])];
  if (basis === 'guide') notes.push('support value (AP, draw, shield, healing, team buffs) is not scored; the guide\'s stat priorities are used');
  return gd.characterById[characterId] ? notes : [];
}

/** The characters that have a specific note, for the tests. */
export const MODEL_COVERAGE_IDS = Object.keys(NOTES);

/**
 * "Could be better with the right Save Data" (the owner, 2026-11-20): the optimizer's baseline is the memory fragments you own.
 * Bonuses that depend on how the Save Data deck is played (a set condition, a Potential 7 bonus on one card) stay at 0% in
 * the score. These notes only say what a deck built around them could add at best, in percent of this character's kit
 * damage; numbers are the 100% column of the ledger's Packet A/B tables (2026-11-20, read-only calculation). Display only:
 * no score, weight or default changes because of them.
 */
const SET_UPSIDE: Record<string, { setId: string; trigger: string; pct: number }> = {
  amir: { setId: 'conquerors-aspect', trigger: 'cards that cost exactly 1 AP', pct: 14.5 },
  haru: { setId: 'conquerors-aspect', trigger: 'cards that cost exactly 1 AP', pct: 11.1 },
  fei: { setId: 'prelude-to-a-hero', trigger: 'turns where one of her Passion/Void Attack cards was Discarded', pct: 8 },
  selena: { setId: 'prelude-to-a-hero', trigger: 'turns where one of her Passion/Void Attack cards was Discarded', pct: 8.5 },
  hilde: { setId: 'seths-scarab', trigger: 'Basic cards', pct: 20 },
  kayron: { setId: 'line-of-justice', trigger: 'cards that cost 2 AP or more', pct: 14.3 },
  luke: { setId: 'battlefield-evolution', trigger: 'all three Evolving Battlefield conditions', pct: 11.1 },
  sereniel: { setId: 'battlefield-evolution', trigger: 'all three Evolving Battlefield conditions', pct: 12.5 },
};

/** Potential 7 bonuses on one card (damage cards only: Mika's is a heal and has no entry). */
const P7_UPSIDE: Record<string, { card: string; pct: number }> = {
  beryl: { card: 'Charged Shot', pct: 9.1 },
  chizuru: { card: 'Bind cards', pct: 15 },
  haru: { card: 'Anchor Shot', pct: 9.1 },
  khalipe: { card: 'Vulture Ejection', pct: 18.2 },
  lucas: { card: 'Launcher Bullet', pct: 4.8 },
  luke: { card: 'Handgun Bullet', pct: 15 },
  maribell: { card: 'Basic and Signature cards', pct: 4.8 },
  rei: { card: "Predator's Blade", pct: 30 },
  yuki: { card: 'Flash Slash and Iceberg Cleave', pct: 10 },
};

/** The set ids with a Save Data note, for the tests. */
export const SAVE_DATA_SET_IDS = [...new Set(Object.values(SET_UPSIDE).map((x) => x.setId))];
export const SAVE_DATA_P7_IDS = Object.keys(P7_UPSIDE);

/**
 * One line per bonus this character's score leaves out because it depends on the deck. `uncounted` is the list of
 * recommended sets that are at 0% for this character (see uncounted.ts); a set note shows only for those.
 */
export function saveDataNotes(characterId: string, uncounted: { setId: string; name: string; pieces: number }[]): string[] {
  const out: string[] = [];
  const set = SET_UPSIDE[characterId];
  const hit = set ? uncounted.find((u) => u.setId === set.setId) : undefined;
  if (set && hit) out.push(`${hit.name} ${hit.pieces}pc counts only ${set.trigger}: with a Save Data deck built around it, up to +${set.pct}% damage (not counted here)`);
  const p7 = P7_UPSIDE[characterId];
  if (p7) out.push(`Potential 7 on ${p7.card}: with a Save Data deck that plays it often, up to +${p7.pct}% damage once the stat threshold is met (not counted here)`);
  return out;
}
