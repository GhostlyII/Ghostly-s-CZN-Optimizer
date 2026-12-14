import { describe, expect, it } from 'vitest';
import { accountBuildRanks } from '@/domain/calc/accountRanks';
import { attentionScore, collapseIdentical, goalBars, levelWarning, olderThanDays, pieceKey, pieceListText, rankDelta, reasonChip, shortNextStep, worthBuilding } from '@/domain/calc/pageViews';
import { defaultCharacterState } from '@/domain/calc/stats';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { DASH_HALF, DASH_WIDGETS, layoutGroups, moveWidget, normalizeLayout } from '@/ui/pagePrefs';

const gd = bundledGameData();

function geared() {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 80, seed: 3, levels: 'max' });
  for (const cid of ['renoa', 'rin']) {
    for (const slot of SLOT_IDS) {
      const f = account.inventory.find((x) => x.slot === slot && !x.equippedBy);
      if (f) f.equippedBy = cid;
    }
    account.characters[cid] = { ...defaultCharacterState(gd, cid), owned: true };
  }
  return account;
}

describe('page views: Dashboard helpers (DB1, DB8)', () => {
  it('words the next grade as a short line and handles empty and finished builds', () => {
    const account = geared();
    const ranks = accountBuildRanks(gd, account);
    expect(ranks.size).toBe(2);
    for (const r of ranks.values()) expect(shortNextStep(r)).toMatch(/to (A|S|SS|SSS)$|stat goals|Fully built/);
    const fake = { ...[...ranks.values()][0], pieces: 0 };
    expect(shortNextStep(fake)).toBe('Equip pieces first');
    const done = { ...[...ranks.values()][0], percent: 130, unmet: [], unmetRequired: [], unmetOptional: [], targetsMet: true };
    expect(shortNextStep(done)).toBe('Fully built');
  });

  it('suggests the best owned DPS per attribute with none at A, then supports', () => {
    const everyone = new Set(gd.characters.map((c) => c.id));
    const rows = worthBuilding(gd, new Map(), everyone);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(5);
    const dps = rows.filter((r) => r.kind === 'dps');
    expect(dps.every((r) => /^No \w+ DPS at A yet$/.test(r.reason) && r.id)).toBe(true);
    const attrs = dps.map((r) => gd.characterById[r.id!].attribute);
    expect(new Set(attrs).size).toBe(attrs.length);
    // supports come after the attribute rows, most recommended teams first
    const kinds = rows.map((r) => r.kind);
    expect(kinds.join(',')).toBe([...kinds].sort((x, y) => (x === y ? 0 : x === 'dps' ? -1 : 1)).join(','));
    const sup = worthBuilding(gd, new Map(), everyone, 50).filter((r) => r.kind === 'support');
    expect(sup.every((r) => /^In \d+ recommended teams?$/.test(r.reason))).toBe(true);
    const counts = sup.map((r) => r.teams);
    expect([...counts].sort((a, b) => b - a)).toEqual(counts);
  });

  it('shows "No <Attribute> DPS owned" for an attribute with no owned DPS, naming a pick only with Include unowned', () => {
    const none = new Set<string>();
    const rows = worthBuilding(gd, new Map(), none, 50);
    const owned = rows.filter((r) => /DPS owned$/.test(r.reason));
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.every((r) => r.id === null && r.attribute)).toBe(true);
    expect(rows.every((r) => r.kind === 'dps')).toBe(true);
    const withUnowned = worthBuilding(gd, new Map(), none, 50, true).filter((r) => /DPS owned$/.test(r.reason));
    expect(withUnowned.length).toBe(owned.length);
    for (const r of withUnowned) expect(gd.characterById[r.id!].attribute).toBe(r.attribute);
    // when every DPS is at A there is nothing left for attributes, only supports
    const allDps = gd.characters.filter((c) => gd.damageDealers.includes(c.id) || gd.supportRoles[c.id]?.includes('subdps')).map((c) => c.id);
    const covered = new Map(allDps.map((id) => [id, { rank: 'a', pieces: 6, percent: 82 }])) as unknown as Parameters<typeof worthBuilding>[1];
    const sup = worthBuilding(gd, covered, new Set(gd.characters.map((c) => c.id)));
    expect(sup.length).toBeGreaterThan(0);
    expect(sup.every((r) => r.kind === 'support')).toBe(true);
  });

  it('reports rank change in whole percent points, null when nothing changed or nothing was saved', () => {
    expect(rankDelta(91.9, 88.2)).toBe(3);
    expect(rankDelta(80.5, 85)).toBe(-5);
    expect(rankDelta(80.5, 80.1)).toBeNull();
    expect(rankDelta(80, undefined)).toBeNull();
  });

  it('keeps a dashboard layout valid: unknown widgets dropped, new ones appended, grouping side-by-side widgets', () => {
    expect(normalizeLayout(null).order).toEqual([...DASH_WIDGETS]);
    const l = normalizeLayout({ order: ['sets', 'nope', 'top', 'sets'], hidden: ['top', 'x'] });
    expect(l.order.slice(0, 2)).toEqual(['sets', 'top']);
    expect(new Set(l.order).size).toBe(DASH_WIDGETS.length);
    expect(l.hidden).toEqual(['top']);
    expect(moveWidget(['top', 'tiles'], 'tiles', -1)).toEqual(['tiles', 'top']);
    expect(moveWidget(['top', 'tiles'], 'top', -1)).toEqual(['top', 'tiles']);
    const groups = layoutGroups({ order: [...DASH_WIDGETS], hidden: ['next'] });
    expect(groups.map((g) => g.join('+'))).toEqual(['top', 'tiles', 'worth+relics+characters+sets+activity']);
    expect(layoutGroups({ order: [...DASH_WIDGETS], hidden: [] }).map((g) => g.join('+'))).toEqual(['top', 'tiles', 'worth+next+relics+characters+sets+activity']);
    // a layout saved before "worth" existed gets it just before "next"
    expect(normalizeLayout({ order: ['top', 'tiles', 'next', 'relics'], hidden: [] }).order.slice(0, 5)).toEqual(['top', 'tiles', 'worth', 'next', 'relics']);
    expect(DASH_HALF.every((w) => DASH_WIDGETS.includes(w))).toBe(true);
  });
});

describe('page views: Characters helpers (CH8, CH10, CH12)', () => {
  it('sorts "needs attention": owned without a build first, then partly built, low level and promotion count', () => {
    const none = attentionScore({ owned: true, pieces: 0, level: 20, promotion: 1 });
    const part = attentionScore({ owned: true, pieces: 4, level: 60, promotion: 5 });
    const full = attentionScore({ owned: true, pieces: 6, level: 60, promotion: 5 });
    expect(none).toBeGreaterThan(part);
    expect(part).toBeGreaterThan(full);
    expect(full).toBe(0);
    expect(attentionScore({ owned: false, pieces: 0, level: 1, promotion: 0 })).toBe(0);
  });

  it('words a low level or promotion, and says nothing for maxed or unknown values', () => {
    expect(levelWarning(20, null)).toBe('level 20 of 60');
    expect(levelWarning(20, 2)).toBe('level 20 of 60 and promotion 2 of 5');
    expect(levelWarning(60, 5)).toBeNull();
    expect(levelWarning(null, null)).toBeNull();
  });

  it('lists a geared character\'s stat goals with the current value, and nothing without gear; the numbers match the build rank check', () => {
    const account = geared();
    expect(goalBars(gd, emptyAccount(), 'renoa')).toEqual([]);
    const bars = goalBars(gd, account, 'renoa');
    const r = accountBuildRanks(gd, account).get('renoa')!;
    for (const b of bars) {
      expect(b.fill).toBeGreaterThanOrEqual(0);
      expect(b.fill).toBeLessThanOrEqual(1);
      if (b.ok) expect(b.fill).toBe(1);
    }
    // every goal the rank calls missed is a bar that is not ok, and the other way round
    expect(bars.filter((b) => !b.ok).length).toBe(r.unmet.length);
  });
});

describe('page views: Assessment helpers (AS2, AS5, AS10, AS11)', () => {
  it('turns reason sentences into short chips', () => {
    expect(reasonChip('Crit DMG main stat is not in the builds of Renoa.')).toBe('Main stat not in builds');
    expect(reasonChip('none of its sub-stats is a goal for Rin.')).toBe('No goal sub-stat');
    expect(reasonChip('Only 1 goal sub-stat of 4 (ATK) for Rin.')).toBe('Only 1 goal sub-stat');
    expect(reasonChip("No character's builds use Black Wing.")).toBe('No build uses this set');
    expect(reasonChip('Even its best (61) stays under the Shock piece of Renoa.')).toBe('Worn piece is better');
    expect(reasonChip('Better now than the Shock piece of Rin.')).toBe('Better than the worn piece');
    expect(reasonChip('Locked, so it is kept (it would otherwise be a discard).')).toBe('Locked');
    expect(reasonChip('Something entirely new that the app says in many words')).toBe('Something entirely new that…');
  });

  it('collapses identical pieces into one row with a count, but never merges locked or worn ones with plain ones', () => {
    const [a] = generateFragments(gd, { count: 1, seed: 5, levels: 'max' });
    const copies = [0, 1, 2].map((i) => ({ ...a, id: `c${i}` }));
    const locked = { ...a, id: 'l', locked: true };
    const other = { ...a, id: 'o', level: a.level === 0 ? 1 : 0 };
    const assessment = { verdict: 'discard' } as never;
    const rows = [...copies, locked, other].map((f) => ({ f, a: assessment }));
    const groups = collapseIdentical(rows);
    expect(groups.map((g) => g.items.length)).toEqual([3, 1, 1]);
    expect(pieceKey(copies[0])).toBe(pieceKey(copies[2]));
    expect(pieceKey(copies[0])).not.toBe(pieceKey(locked));
  });

  it('writes the list as plain text, one piece per line', () => {
    const frags = generateFragments(gd, { count: 3, seed: 8, levels: 'max' });
    const text = pieceListText(gd, frags.map((f) => ({ f, a: { verdict: 'discard' } as never })));
    const lines = text.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('Set | Slot | Level | Main stat | Sub-stats');
    expect(lines[1]).toContain(gd.setById[frags[0].setId].name);
  });

  it('knows when a date is old, missing or invalid', () => {
    const now = Date.parse('2026-11-23T00:00:00Z');
    expect(olderThanDays('2026-11-20T00:00:00Z', 14, now)).toBe(false);
    expect(olderThanDays('2026-10-01T00:00:00Z', 14, now)).toBe(true);
    expect(olderThanDays(null, 14, now)).toBe(true);
    expect(olderThanDays('not a date', 14, now)).toBe(true);
  });
});
