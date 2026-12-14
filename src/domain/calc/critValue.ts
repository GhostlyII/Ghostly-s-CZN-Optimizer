import type { Fragment } from '../types';
import { meanRoll } from './rolls';

/**
 * 5.0.138 Crit Value of a piece: 2 x Crit Chance + Crit DMG, counted from the SUBSTATS only (values in %). It ignores the
 * character; it is a quick way to compare crit rolls, not a grade. Display only: nothing here changes a score or a result.
 */
export interface CritValue {
  /** 2 x Crit Chance + Crit DMG of the substats, rounded to 0.1 (the game shows substats in 0.1 steps). */
  cv: number;
  /** About how many average Crit DMG rolls the Crit Value is worth (cv / the mean Crit DMG roll). */
  rolls: number;
  /** The main stat is Crit Chance or Crit DMG; it is not part of cv. */
  mainCrit: boolean;
}

export function critValue(f: Pick<Fragment, 'mainStat' | 'substats'>): CritValue {
  let raw = 0;
  for (const s of f.substats) {
    if (s.stat === 'critRate') raw += 2 * s.value;
    else if (s.stat === 'critDmg') raw += s.value;
  }
  const cv = Math.round(raw * 10) / 10;
  const roll = meanRoll('critDmg');
  return { cv, rolls: roll > 0 ? cv / roll : 0, mainCrit: f.mainStat.stat === 'critRate' || f.mainStat.stat === 'critDmg' };
}

/** The Crit Value of a whole build: the six pieces' Crit Values added up. */
export function buildCritValue(pieces: Pick<Fragment, 'mainStat' | 'substats'>[]): number {
  return Math.round(pieces.reduce((n, f) => n + critValue(f).cv, 0) * 10) / 10;
}

/** The hover text of a Crit Value chip or cell (one wording everywhere). */
export function critValueTitle(v: CritValue): string {
  return `Crit Value: 2 × Crit Chance + Crit DMG from the substats (about ${v.rolls.toFixed(1)} crit rolls). It ignores the character; the grade is for the character.${v.mainCrit ? ' Main stat Crit not included.' : ''}`;
}
