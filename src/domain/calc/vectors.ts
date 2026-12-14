import { STAT_IDS, type Fragment, type StatId } from '../types';

/** Fixed-length numeric vector indexed by StatId order (fast arithmetic for the optimizer). */
export type StatVec = Float64Array;

export const DIMS = STAT_IDS.length;
export const STAT_INDEX: Record<StatId, number> = Object.fromEntries(STAT_IDS.map((s, i) => [s, i])) as Record<StatId, number>;

export const I = STAT_INDEX;

export function emptyVec(): StatVec {
  return new Float64Array(DIMS);
}

export function addInto(target: StatVec, src: StatVec, scale = 1): StatVec {
  for (let i = 0; i < DIMS; i++) target[i] += src[i] * scale;
  return target;
}

export function fragmentVec(f: Pick<Fragment, 'mainStat' | 'substats'>): StatVec {
  const v = emptyVec();
  v[STAT_INDEX[f.mainStat.stat]] += f.mainStat.value;
  for (const s of f.substats) v[STAT_INDEX[s.stat]] += s.value;
  return v;
}

