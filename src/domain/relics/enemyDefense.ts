import enemyJson from '@data/game/enemy-defense.json';

/**
 * The game's enemy stat levels (5.0.132, the owner: "I want accuracy"): each level's Defense and the damage multiplier the game applies against it
 * (mon_stat stat_<level> dmg_decrease_rate; level 135 = 0.3357, level 170 = 0.3226). Fixed Damage ignores it. Level 0 = no defense.
 */
export interface EnemyLevel {
  level: number;
  def: number;
  rate: number;
}

const levels = (enemyJson as unknown as { levels: EnemyLevel[] }).levels;

export const MAX_ENEMY_LEVEL = levels.length ? levels[levels.length - 1].level : 0;

export function enemyLevel(level: number): EnemyLevel | null {
  if (!level) return null;
  return levels.find((l) => l.level === level) ?? null;
}
