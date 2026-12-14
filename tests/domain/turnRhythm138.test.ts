import { describe, expect, it } from 'vitest';
import { kitGain } from '@/domain/relics/kitGain';
import { relicData, type RelicItem } from '@/domain/relics/relics';

// 5.0.138 Phase 2.6b: "On odd turns" / "On even turns" count at 1 in 2.
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const DAY = relic('eq_sec_011'); // Verdant Day: "On odd turns, +8% Attack, +12% Defense"
const NIGHT = relic('eq_sec_012'); // Verdant Night: "On even turns, +12% Attack, +8% Defense"
/** The same Attack part as a plain always-on line, so its value is the full gain. */
const alwaysOn = (item: RelicItem): RelicItem => {
  const atk = item.effects!.find((e) => e.kind === 'atkPct')!;
  return {
    ...item,
    id: `${item.id}_always`,
    lines: [{ text: `+${atk.value}% Attack`, scope: 'self', kinds: ['stat'], keywords: [], structuredTargets: [] }],
    effects: [{ ...atk, condition: null }],
  };
};
const gainFor = (item: RelicItem) => kitGain(item, 'tressa', 'Tressa', 'passion', false);

describe('odd / even turn rhythm', () => {
  for (const [name, item, turns] of [['Verdant Day', DAY, 'odd', 8], ['Verdant Night', NIGHT, 'even', 12]] as const) {
    it(`${name} counts its Attack part at half of the always-on value, and says so`, () => {
      const full = gainFor(alwaysOn(item));
      const g = gainFor(item);
      expect(full.gain).toBeGreaterThan(1);
      // Only the Attack part moves a damage dealer's estimate on Tressa's cards; the Defense part adds nothing there.
      expect(g.gain).toBeCloseTo(full.gain / 2, 6);
      expect(g.notes).toContain(`Counted on ${turns} turns, or one turn in two.`);
    });
  }

  it('is not counted as situational any more (no "not ranked" note for the turn condition)', () => {
    expect(gainFor(DAY).notes.join(' ')).not.toMatch(/Not counted/);
  });
});
