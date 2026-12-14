// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { BuildRank } from '@/domain/calc/buildRank';
import { fmtGradePct } from '@/ui/format';
import { BuildRankBadge, buildRankTitle } from '@/ui/components/common';

afterEach(cleanup);

describe('GB-C8 grade percentages show two decimals, cut off, never rounded up', () => {
  it('formats with two decimals truncated toward zero', () => {
    expect(fmtGradePct(112.77)).toBe('112.77%');
    expect(fmtGradePct(112.999)).toBe('112.99%'); // below the SSS threshold of 113: never "113%"
    expect(fmtGradePct(113)).toBe('113.00%');
    expect(fmtGradePct(0)).toBe('0.00%');
    expect(fmtGradePct(99.5)).toBe('99.50%');
    expect(fmtGradePct(99.29)).toBe('99.29%'); // a float artefact (99.28999...) does not lose a hundredth
    expect(fmtGradePct(89.9999)).toBe('89.99%');
  });

  it('a build rank percent renders with two decimals, in the badge and in its tooltip', () => {
    const r = { rank: 'sss', modifier: '', label: 'SS', percent: 112.999, rawPercent: 112.999, perfectPercent: null, nextAt: 113, zero: { reachable: false, missing: [] }, unmet: [], cappedByTargets: false, gameBar: null, rollLuck: null, usefulRolls: null, standardUsefulRolls: null, totalRolls: 0, pieceRatings: {} } as unknown as BuildRank;
    render(<BuildRankBadge r={r} showPercent />);
    expect(screen.getByTestId('build-rank')).toHaveTextContent('112.99%');
    expect(screen.getByTestId('build-rank')).not.toHaveTextContent('113%');
    expect(buildRankTitle(r)).toContain('112.99% of this character');
    expect(buildRankTitle(r)).toContain('Next rank at 113%'); // thresholds keep their own text
  });
});
