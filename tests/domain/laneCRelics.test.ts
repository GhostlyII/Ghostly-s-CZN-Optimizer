import { describe, expect, it } from 'vitest';
import { relicData } from '@/domain/relics/relics';
import { relicCompareRows, relicPickIdsByPiece, suggestedForRoster } from '@/domain/relics/rosterPicks';
import { relicPicksByPiece } from '@/domain/relics/advisor';

describe('Lane C Q34: relics compare and roster filter (display only)', () => {
  const picks = relicPickIdsByPiece(() => null);
  it('gives the same pieces as the existing by-name advice, only by character id', () => {
    const names = relicPicksByPiece(() => null);
    expect([...picks.keys()].sort()).toEqual([...names.keys()].sort());
    for (const [piece, ids] of picks) expect(ids).toHaveLength(names.get(piece)!.length);
  });

  it('keeps only pieces suggested for an owned character', () => {
    const [piece, ids] = [...picks][0];
    const items = relicData.items.filter((i) => picks.has(i.id));
    expect(suggestedForRoster(items, picks, new Set(ids)).map((i) => i.id)).toContain(piece);
    expect(suggestedForRoster(items, picks, new Set())).toEqual([]);
    expect(suggestedForRoster(items, picks, new Set(['nobody-at-all']))).toEqual([]);
    const only = suggestedForRoster(items, picks, new Set([ids[0]]));
    for (const i of only) expect(picks.get(i.id)).toContain(ids[0]);
  });

  it('compare rows mark what differs and read the same for identical pieces', () => {
    const [a, b] = relicData.items.filter((i) => i.slot !== relicData.items[0].slot).slice(0, 1).concat(relicData.items[0]);
    const rows = relicCompareRows(a, b);
    // 5.0.133: Found in (Chaos world, General or Sortie) replaces the Season and Sortie only rows.
    expect(rows.map((r) => r.label)).toEqual(['Slot', 'Rarity', 'Found in', 'Stat at 5 stars', 'Effects']);
    expect(rows.some((r) => r.label === 'Source')).toBe(false); // 5.0.125: no relic source until real acquisition data exists
    expect(rows.find((r) => r.label === 'Slot')!.same).toBe(false);
    const self = relicCompareRows(a, a);
    expect(self.every((r) => r.same)).toBe(true);
    expect(rows.find((r) => r.label === 'Effects')!.a).toMatch(/^(Self|Team): /);
  });
});
