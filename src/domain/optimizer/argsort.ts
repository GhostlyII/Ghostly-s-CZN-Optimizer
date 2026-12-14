/**
 * Sort idx[0..n) so that keys[idx[i]] is non-increasing, ties broken by smaller index first.
 * In-place iterative quicksort without a comparator callback (much faster than Array#sort with a
 * closure). The order must be exact: the optimizer's early-break rule relies on it.
 */
export function argsortDesc(keys: Float64Array, idx: Int32Array, n: number): void {
  for (let i = 0; i < n; i++) idx[i] = i;
  if (n < 2) return;
  const stack: number[] = [0, n - 1];
  while (stack.length) {
    let hi = stack.pop()!;
    let lo = stack.pop()!;
    while (hi - lo > 16) {
      const mid = (lo + hi) >> 1;
      // median-of-three pivot (by the same total order)
      let a = idx[lo];
      let b = idx[mid];
      let c = idx[hi];
      if (before(keys, b, a)) [a, b] = [b, a];
      if (before(keys, c, b)) {
        [b, c] = [c, b];
        if (before(keys, b, a)) [a, b] = [b, a];
      }
      const pk = keys[b];
      const pi = b;
      let i = lo;
      let j = hi;
      while (i <= j) {
        while (keys[idx[i]] > pk || (keys[idx[i]] === pk && idx[i] < pi)) i++;
        while (pk > keys[idx[j]] || (pk === keys[idx[j]] && pi < idx[j])) j--;
        if (i <= j) {
          const t = idx[i];
          idx[i] = idx[j];
          idx[j] = t;
          i++;
          j--;
        }
      }
      if (j - lo < hi - i) {
        if (lo < j) stack.push(lo, j);
        lo = i;
      } else {
        if (i < hi) stack.push(i, hi);
        hi = j;
      }
    }
    for (let i = lo + 1; i <= hi; i++) {
      const v = idx[i];
      let j = i - 1;
      while (j >= lo && before(keys, v, idx[j])) {
        idx[j + 1] = idx[j];
        j--;
      }
      idx[j + 1] = v;
    }
  }
}

function before(keys: Float64Array, a: number, b: number): boolean {
  return keys[a] > keys[b] || (keys[a] === keys[b] && a < b);
}
