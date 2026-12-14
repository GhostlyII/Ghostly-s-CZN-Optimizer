import type { BuildProfile, StatId } from '../types';

/**
 * Public release builds name the built-in builds by what they aim for instead of by guide (the owner, 2026-10-31):
 * "Prydwen - Offensive" -> "Offensive", a plain "Sproot" -> its Ideal main-stat focus ("Crit Rate + Crit DMG").
 * Test builds keep the source names to tell guides apart; credit stays on the Sources page and in the notices.
 * Only display names change: ids, sources and links are untouched.
 */
const SOURCE_PREFIX = /^(Prydwen|Sproot)(\s*-\s*|\s+|$)/i;

export function releaseProfileNames(lists: Iterable<BuildProfile[]>, statLabel: (s: StatId) => string): void {
  for (const list of lists) {
    const used = new Set<string>();
    for (const p of list) {
      if (p.custom || !SOURCE_PREFIX.test(p.name)) {
        used.add(p.name);
        continue;
      }
      const rest = p.name.replace(SOURCE_PREFIX, '').trim();
      const focus = p.mainStats.ideal?.tiers.flatMap((t) => t.stats).map(statLabel).join(' + ');
      let name = rest || focus || 'Recommended';
      if (used.has(name)) name = `${name} (alt)`;
      for (let n = 2; used.has(name); n++) name = `${rest || focus || 'Recommended'} (alt ${n})`;
      used.add(name);
      p.name = name;
      for (const opt of p.setOptions) {
        const label = opt.label.replace(SOURCE_PREFIX, '').trim();
        opt.label = label.charAt(0).toUpperCase() + label.slice(1) || opt.label;
      }
    }
  }
}
