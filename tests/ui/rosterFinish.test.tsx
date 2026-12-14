// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { combineRoster } from '@/domain/optimizer/roster';
import { runSearch } from '@/domain/optimizer/search';
import type { SearchRequest } from '@/domain/optimizer/types';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';

const gd = bundledGameData();
const ORDER = ['renoa', 'olga', 'nine'];

// A fake optimizer client: the first search waits until it is cancelled (so the dialog stays in the searching step),
// later searches answer at once. Cancelling gives the best build found so far with the status "cancelled".
const control = { searches: 0, release: null as null | (() => void) };
vi.mock('@/domain/optimizer/client', async (original) => {
  const real = await original<typeof import('@/domain/optimizer/client')>();
  const fake = {
    runParallel(req: SearchRequest) {
      control.searches++;
      const report = runSearch({ ...req, limits: { ...req.limits, timeMs: 500 } });
      if (control.searches === 1) {
        let cancel!: () => void;
        const promise = new Promise((resolve) => {
          cancel = () => resolve({ ...report, status: 'cancelled' as const });
          control.release = cancel;
        });
        return { promise, cancel };
      }
      return { promise: Promise.resolve(report), cancel: () => undefined };
    },
    combineRoster: (_id: string, members: Parameters<typeof combineRoster>[0], ms: number) => Promise.resolve(combineRoster(members, ms)),
  };
  return { ...real, optimizerClient: () => fake as never };
});

const { RosterDialog } = await import('@/ui/components/CharacterGoalsView');

beforeEach(async () => {
  control.searches = 0;
  control.release = null;
  useUi.setState({ toasts: [] });
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    // Pieces of the sets the three characters' game builds ask for (a random sample rarely holds a full 4 + 2 of one build's sets)
    const sets = [...new Set(ORDER.flatMap((id) => gd.profilesByCharacter[id][0].setOptions.flatMap((o) => o.sets.map((s) => s.setId))))];
    useApp.getState().addFragments(generateFragments(gd, { count: 150, seed: 5, levels: 'max', sets }));
    for (const id of ORDER) useApp.getState().updateCharacter(id, { owned: true });
    useApp.getState().updateSettings({ defaultTimeLimitSec: 1 });
  });
});
afterEach(cleanup);

it('shows Finish now while searching, and Apply stays available for the plan it makes (2026-11-20)', async () => {
  render(<RosterDialog priority={ORDER} onClose={() => undefined} />);
  expect(screen.queryByTestId('roster-finish-now')).toBeNull();
  await userEvent.click(await screen.findByTestId('roster-start'));
  const finish = await screen.findByTestId('roster-finish-now');
  await userEvent.click(finish);
  await screen.findByTestId('roster-result', {}, { timeout: 20000 });
  // Stopped after the first search: the plan says who was not searched and can still be applied.
  expect(screen.getByTestId('roster-result')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('roster-apply')).toBeEnabled());
  expect(screen.queryByTestId('roster-finish-now')).toBeNull();
  expect(control.searches).toBe(1);
}, 30000);

it('Stop throws the plan away: Apply is disabled (2026-11-20)', async () => {
  render(<RosterDialog priority={ORDER} onClose={() => undefined} />);
  await userEvent.click(await screen.findByTestId('roster-start'));
  await userEvent.click(await screen.findByTestId('roster-cancel'));
  await screen.findByTestId('roster-result', {}, { timeout: 20000 });
  await waitFor(() => expect(screen.getByTestId('roster-apply')).toBeDisabled());
}, 30000);
