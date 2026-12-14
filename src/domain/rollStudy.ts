/** The roll features are not part of this copy: the row type stays so other code compiles, and no row is ever built. */
export type RollStudyRow = {
  date_utc: string;
  game_patch: string;
  rarity: string;
  level_before: number;
  level_after: number;
  eligible_lines: string;
  outcome_type: 'increase' | 'reveal';
  line_hit: number;
};

export interface RollStudyContext {
  matchedPiece: boolean;
  screen: string;
  now: Date;
}

export function rollStudyRow(_gd: unknown, _before: unknown, _after: unknown, _ctx: RollStudyContext): RollStudyRow | null {
  return null;
}
