import { describe, expect, it } from 'vitest';
import { argsortDesc } from '@/domain/optimizer/argsort';
import { seededRandom } from '@/domain/inventory/sample';

describe('argsortDesc', () => {
  for (const [n, distinct] of [
    [0, 5],
    [1, 5],
    [2, 2],
    [17, 3],
    [100, 1000],
    [500, 7],
    [2000, 50],
    [3000, 100000],
  ] as const) {
    it(`matches a reference sort (n=${n}, ${distinct} distinct keys)`, () => {
      const rng = seededRandom(n * 31 + distinct);
      const keys = new Float64Array(n).map(() => Math.floor(rng() * distinct) / 7);
      const idx = new Int32Array(n);
      argsortDesc(keys, idx, n);
      const ref = Array.from({ length: n }, (_, i) => i).sort((a, b) => keys[b] - keys[a] || a - b);
      expect(Array.from(idx)).toEqual(ref);
    });
  }
});
