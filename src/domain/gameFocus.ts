import { characterPlay } from './relics/characterPlay';

/**
 * The game's own focus wording for a combatant (data/game/character-play.json `guide`: "An offense- / support- / defense-focused Combatant...";
 * 28 offense, 8 support, 5 defense). It decides the role of the game build (game round C9, the owner 2026-12-05); a missing crit sub-stat in the
 * game's list does not (that rule made Owen a support although the game calls him offense-focused).
 */
export type GameFocus = 'offense' | 'support' | 'defense';

/** Release 1.0 (the owner 2026-12-12): Adelheid is a tank / support; the game's "defense-focused" wording made her the only support labelled DPS. */
const SUPPORT_FOCUS: ReadonlySet<string> = new Set(['adelheid']);

export function gameFocusOf(characterId: string): GameFocus | null {
  if (SUPPORT_FOCUS.has(characterId)) return 'support';
  const m = /-?(offense|support|defense)-focused/i.exec(characterPlay(characterId)?.guide ?? '');
  return m ? (m[1].toLowerCase() as GameFocus) : null;
}

/**
 * Defense-focused units open on the Damage goal (their counters and hits scale with DEF) except those whose damage is the shield itself
 * (the owner, 2026-12-05): Adelheid (Blessing -> Shield) and Maribell (Shelter Strike damage = current Shield, a damage route, not support).
 * Magna is a counterattack unit (DEF-based counters), and Amir and Khalipe keep their DEF-scaling damage.
 */
export const DEFENSE_SHIELD_GOAL: ReadonlySet<string> = new Set(['maribell']);
