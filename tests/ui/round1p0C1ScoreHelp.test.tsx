// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { BuildRank } from '@/domain/calc/buildRank';
import { ScoreHelp } from '@/ui/components/ScoreHelp';
import { CharacterRankHelp } from '@/ui/components/CharacterListExtras';
import { useApp } from '@/state/store';
import { MemoryStorageAdapter } from '@/persistence/adapters';

afterEach(cleanup);

const rank = (over: Partial<BuildRank>) => ({ label: 'B+', percent: 71.4, nextAt: 80, unmetRequired: [], unmetOptional: [], ...over }) as unknown as BuildRank;

it('opens on click, lists unmet goals with the right suffix, closes on Escape', async () => {
  render(
    <ScoreHelp rank={rank({ unmetRequired: ['Crit Chance 60+'], unmetOptional: ['Crit DMG 200+'] })} rolls={[{ label: 'Crit DMG', gain: '+1.2%' }]}>
      <b>977.8</b>
    </ScoreHelp>,
  );
  expect(screen.getByText('977.8')).toBeInTheDocument();
  expect(screen.queryByTestId('score-help-panel')).toBeNull();
  await userEvent.click(screen.getByTestId('score-help'));
  const panel = screen.getByTestId('score-help-panel');
  expect(panel).toHaveTextContent('How to raise this');
  expect(panel).toHaveTextContent('How to raise this · B+'); // the grade letter
  expect(screen.getByTestId('score-help-grade')).toHaveTextContent(/^Build grade 71\.\d\d%/); // the numeric percentage, two decimals (game round C8)
  expect(panel).toHaveTextContent('Crit Chance 60+ (needed for A)');
  expect(panel).toHaveTextContent('Crit DMG 200+ (needed for S)');
  expect(panel).toHaveTextContent('Next grade at 80%');
  expect(panel).toHaveTextContent('Best next rolls: Crit DMG +1.2%');
  expect(panel).toHaveTextContent('does not change the search');
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByTestId('score-help-panel')).toBeNull();
});

it('says all goals met and top grade when nothing is left', async () => {
  render(<ScoreHelp rank={rank({ nextAt: null })}><b>1</b></ScoreHelp>);
  await userEvent.click(screen.getByTestId('score-help'));
  expect(screen.getByTestId('score-help-panel')).toHaveTextContent('All goals met.');
  expect(screen.getByTestId('score-help-panel')).toHaveTextContent('Top grade reached.');
});

it('inside a list row the rank help opens on click and closes on Escape', async () => {
  await useApp.getState().init(new MemoryStorageAdapter());
  render(
    <div onKeyDown={() => {}}>
      <CharacterRankHelp characterId="rossweisse" rank={rank({})}><b>B+</b></CharacterRankHelp>
    </div>,
  );
  await userEvent.click(screen.getByTestId('score-help'));
  expect(screen.getByTestId('score-help-panel')).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByTestId('score-help-panel')).toBeNull();
});

it('only one help card is open at a time', async () => {
  render(
    <>
      <ScoreHelp rank={rank({})} testId="help-a"><b>A</b></ScoreHelp>
      <ScoreHelp rank={rank({})} testId="help-b"><b>B</b></ScoreHelp>
    </>,
  );
  await userEvent.click(screen.getByTestId('help-a'));
  expect(screen.getAllByTestId('score-help-panel')).toHaveLength(1);
  await userEvent.click(screen.getByTestId('help-b'));
  expect(screen.getAllByTestId('score-help-panel')).toHaveLength(1);
  expect(screen.getByTestId('help-a')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('help-b')).toHaveAttribute('aria-expanded', 'true');
});

it('a hover-opened card closes on mouse leave, a click-opened one stays', async () => {
  vi.useFakeTimers();
  try {
    render(<ScoreHelp rank={rank({})}><b>A</b></ScoreHelp>);
    const t = screen.getByTestId('score-help');
    fireEvent.mouseEnter(t);
    act(() => { vi.advanceTimersByTime(500); });
    expect(screen.getByTestId('score-help-panel')).toBeInTheDocument();
    fireEvent.mouseLeave(t);
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.queryByTestId('score-help-panel')).toBeNull();
    fireEvent.click(t);
    fireEvent.mouseEnter(t);
    fireEvent.mouseLeave(t);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByTestId('score-help-panel')).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});
