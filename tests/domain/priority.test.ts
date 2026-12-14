import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { moveBefore, priorityOrder } from '@/domain/calc/priority';
import type { BuildRank } from '@/domain/calc/buildRank';

const gd = bundledGameData();
const rank = (percent: number) => ({ percent }) as BuildRank;

describe('character priority (Characters → List)', () => {
  it('starts by build rank, best first, then by name; unbuilt characters last', () => {
    const order = priorityOrder(gd, [], new Map([['olga', rank(97)], ['hugo', rank(120)]]));
    expect(order.slice(0, 2)).toEqual(['hugo', 'olga']);
    expect(order).toHaveLength(gd.characters.length);
    expect(order[2]).toBe([...gd.characters].filter((c) => !['hugo', 'olga'].includes(c.id)).sort((a, b) => a.name.localeCompare(b.name))[0].id);
  });

  it("keeps the player's order, drops unknown ids and adds new characters after it", () => {
    const order = priorityOrder(gd, ['rin', 'nobody', 'kayron', 'rin'], new Map([['olga', rank(97)]]));
    expect(order.slice(0, 3)).toEqual(['rin', 'kayron', 'olga']);
    expect(new Set(order).size).toBe(gd.characters.length);
  });

  it('moves a character before another, or to the end', () => {
    expect(moveBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(moveBefore(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
    expect(moveBefore(['a', 'b', 'c'], 'b', 'b')).toEqual(['a', 'b', 'c']);
  });
});

describe('unowned characters sit at the bottom until moved (the owner, 2026-10-23)', () => {
  const owned = new Set(['olga', 'hugo', 'rin']);
  const isOwned = (id: string) => owned.has(id);

  it('puts unowned characters last (by name), even when the saved order has them higher', () => {
    const order = priorityOrder(gd, ['kayron', 'rin', 'olga'], new Map([['hugo', rank(120)]]), isOwned);
    expect(order.slice(0, 3)).toEqual(['rin', 'olga', 'hugo']);
    const bottom = order.slice(3);
    expect(bottom).toContain('kayron');
    expect(bottom).toEqual([...bottom].sort((a, b) => gd.characterById[a].name.localeCompare(gd.characterById[b].name)));
  });

  it('keeps the place of an unowned character the player moved', () => {
    const order = priorityOrder(gd, ['rin', 'kayron', 'olga'], new Map(), isOwned, ['kayron']);
    expect(order.slice(0, 3)).toEqual(['rin', 'kayron', 'olga']);
  });
});
