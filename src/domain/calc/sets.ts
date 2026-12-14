import type { GameData } from '../gameData';
import type { Fragment, SetDef, SetEffect, SetStacking } from '../types';
import { emptyVec, STAT_INDEX, type StatVec } from './vectors';

export interface ActiveSetBonus {
  setId: string;
  name: string;
  pieces: 2 | 4;
  equipped: number;
  /** How many times the bonus applies (1 unless stacking mode is 'perThreshold'). */
  multiplicity: number;
  effects: SetEffect[];
}

export interface SetSummary {
  counts: Record<string, number>;
  active: ActiveSetBonus[];
  /** Sets with pieces equipped but below the threshold (shown as "broken" sets in the UI). */
  incomplete: { setId: string; name: string; equipped: number; needed: number }[];
}

export function multiplicityFor(count: number, pieces: number, stacking: SetStacking): number {
  if (count < pieces) return 0;
  return stacking === 'once' ? 1 : Math.floor(count / pieces);
}

export function countSets(frags: Pick<Fragment, 'setId'>[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of frags) counts[f.setId] = (counts[f.setId] ?? 0) + 1;
  return counts;
}

export function summarizeSets(gd: GameData, frags: Pick<Fragment, 'setId'>[], stacking: SetStacking): SetSummary {
  const counts = countSets(frags);
  const active: ActiveSetBonus[] = [];
  const incomplete: SetSummary['incomplete'] = [];
  for (const [setId, n] of Object.entries(counts)) {
    const def: SetDef | undefined = gd.setById[setId];
    if (!def) continue;
    const m = multiplicityFor(n, def.pieces, stacking);
    if (m > 0) active.push({ setId, name: def.name, pieces: def.pieces, equipped: n, multiplicity: m, effects: def.effects });
    if (n % def.pieces !== 0 && (m === 0 || stacking === 'perThreshold')) {
      incomplete.push({ setId, name: def.name, equipped: n, needed: def.pieces * (Math.floor(n / def.pieces) + 1) });
    }
  }
  active.sort((a, b) => b.pieces - a.pieces || a.name.localeCompare(b.name));
  return { counts, active, incomplete };
}

/** Always-on stat bonuses (kind 'stat') from active sets; these appear on the character screen. */
export function setStatVector(active: ActiveSetBonus[]): StatVec {
  const v = emptyVec();
  for (const a of active) {
    for (const e of a.effects) if (e.kind === 'stat') v[STAT_INDEX[e.stat]] += e.value * a.multiplicity;
  }
  return v;
}

export function uptimeKey(setId: string, effectIndex: number): string {
  return `${setId}#${effectIndex}`;
}
