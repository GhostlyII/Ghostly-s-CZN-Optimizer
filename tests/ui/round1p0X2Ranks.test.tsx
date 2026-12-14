// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { BuildRank } from '@/domain/calc/buildRank';
import { BuildRankBadge } from '@/ui/components/common';
import { ScoreHelp } from '@/ui/components/ScoreHelp';

afterEach(cleanup);

const rank: BuildRank = {
  rank: 's', label: 'S', percent: 94.2, rawPercent: 94.2, nextAt: 95, modifier: '', pieces: 6,
  usefulRolls: 37, standardUsefulRolls: 36, totalRolls: 48, perfectPercent: null,
  gameBar: null, rollLuck: null, damagePercent: 94.2, piecesPercent: 94.2, pieceRatings: {},
  targetsMet: false, unmet: ['DEF ≥ 300'], unmetRequired: [], unmetOptional: ['DEF ≥ 300'],
  cappedByTargets: true, cappedBy: 'optional',
  zero: { reachable: false, missing: ['pieces read in game or synced'] },
};

it('suppresses both native titles within ScoreHelp and keeps standalone help', () => {
  render(<>
    <ScoreHelp rank={rank}><BuildRankBadge r={rank} showPercent /></ScoreHelp>
    <BuildRankBadge r={rank} />
  </>);
  const trigger = screen.getByTestId('score-help');
  expect(trigger.querySelector('[title]')).toBeNull();
  const standalone = screen.getAllByTestId('build-rank').at(-1)!;
  expect(standalone).toHaveAttribute('title', expect.stringContaining('Grade scale'));
  expect(within(standalone).getByText('!')).toHaveAttribute('title', expect.stringContaining('stat goal'));
  fireEvent.click(trigger);
  expect(screen.getByTestId('score-help-grade')).toHaveTextContent(/Build grade 94\.\d\d% · 37 useful rolls/);
  expect(screen.queryByTestId('score-help-zero')).toBeNull();
});

it('shows the actual blocker when the percentage qualifies for ZERO', () => {
  render(<ScoreHelp rank={{ ...rank, label: 'WTF+', percent: 151, nextAt: 150 }}>Rank</ScoreHelp>);
  fireEvent.click(screen.getByTestId('score-help'));
  expect(screen.getByTestId('score-help-zero')).toHaveTextContent('pieces read in game or synced');
  expect(screen.getByTestId('score-help-next')).toHaveTextContent('Meet the ZERO requirements below.');
});

it('keeps the WTF tier and renders the plus separately', () => {
  render(<>
    <BuildRankBadge r={{ ...rank, rank: 'wtf', label: 'WTF' }} />
    <BuildRankBadge r={{ ...rank, rank: 'wtf', label: 'WTF+', modifier: '+' }} />
  </>);
  const [base, plus] = screen.getAllByTestId('build-rank');
  for (const badge of [base, plus]) {
    expect(within(badge).getByText('WTF').closest('.grade-mark')).toHaveAttribute('data-grade', 'wtf');
  }
  expect(within(base).queryByText('+')).toBeNull();
  expect(within(plus).getByText('+')).toBeVisible();
});
