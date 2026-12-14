// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RollWorthTable, bestNextRollText } from '@/ui/components/RollWorthTable';
import type { StatId } from '@/domain/types';

afterEach(cleanup);
const label = (s: StatId) => ({ critRate: 'Crit Chance', critDmg: 'Crit DMG', atkPct: 'ATK%' } as Record<string, string>)[s] ?? s;

describe('bestNextRollText', () => {
  it('one leader', () => {
    expect(bestNextRollText({ stats: [{ stat: 'atkPct', deltaPct: 1.72 }], word: 'damage' }, label)).toBe('Best next roll: ATK% · +1.72% damage');
  });
  it('a tie', () => {
    expect(bestNextRollText({ stats: [{ stat: 'atkPct', deltaPct: 1.72 }, { stat: 'critRate', deltaPct: 1.7 }], word: 'build score' }, label)).toBe('Best next roll: ATK% +1.72% or Crit Chance +1.70% build score');
  });
});

describe('RollWorthTable footLine', () => {
  const rows = [{ stat: 'atkPct', roll: 5, delta: 2, deltaPct: 2, base: 100, why: '' }] as never;
  it('renders the foot row when given and none otherwise', () => {
    const { rerender } = render(<RollWorthTable rows={rows} footLine="Best next roll: ATK% · +2.00% damage" />);
    expect(screen.getByTestId('roll-worth-crit').textContent).toBe('Best next roll: ATK% · +2.00% damage');
    rerender(<RollWorthTable rows={rows} />);
    expect(screen.queryByTestId('roll-worth-crit')).toBeNull();
  });
  it('no baseline: no table and no foot row', () => {
    render(<RollWorthTable rows={[{ stat: 'atkPct', roll: 5, delta: 0, deltaPct: 0, base: 0, why: '' }] as never} footLine={null} />);
    expect(screen.getByTestId('roll-worth-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('roll-worth-crit')).toBeNull();
  });
});
