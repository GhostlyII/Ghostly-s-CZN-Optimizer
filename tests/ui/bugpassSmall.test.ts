import { describe, expect, it } from 'vitest';
import { mergeRecChips } from '@/domain/calc/partners';
import { clampGoalValue, goalLimit } from '@/ui/pages/OptimizerPage';

describe('stat goal clamping', () => {
  it('pulls typed values into the valid range', () => {
    expect(clampGoalValue('critRate', 150)).toBe(100);
    expect(clampGoalValue('critRate', -5)).toBe(0);
    expect(clampGoalValue('atk', 99999)).toBe(goalLimit('atk'));
    expect(clampGoalValue('atk', 1.5)).toBe(2);
    expect(clampGoalValue('critDmg', 150.46)).toBe(150.5);
    expect(clampGoalValue('critRate', 85)).toBe(85);
  });
});

describe('recommended partner chips', () => {
  it('shows a partner once with every note', () => {
    const chips = mergeRecChips(
      [
        { partnerId: 'w', source: 'a', kind: 'ranked', rank: 3, note: 'n1' },
        { partnerId: 'w', source: 'b', kind: 'class', note: 'n2' },
        { partnerId: 'x', source: 'a', kind: 'signature', note: 'n3' },
      ],
      {},
    );
    expect(chips).toHaveLength(2);
    expect(chips[0].label).toBe('#3 · class pick');
  });
});
