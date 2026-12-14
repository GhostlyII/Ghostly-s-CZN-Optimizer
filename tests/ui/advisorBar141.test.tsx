// @vitest-environment jsdom
// 5.0.141 P3: the Suggested relics panel pop-over; the pop-over prints the estimate number once.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { useApp } from '@/state/store';
import { MemoryStorageAdapter } from '@/persistence/adapters';

beforeAll(async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

describe('Suggested relics panel pop-over (5.0.141)', () => {
  it('the pop-over prints the estimate number once: the reason has it, the separate gain sentence does not repeat it', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="renoa" />);
    const bar = screen.getByTestId('relic-advisor');
    // Renoa's weapon pick is a plain +Attack / Damage piece whose reason names the estimate.
    await user.click(within(bar).getByTestId('advisor-pick-open-weapon'));
    const pop = screen.getByTestId('relic-pop');
    const reason = within(pop).getAllByTestId('advisor-reason')[0].textContent ?? '';
    const number = /about (\+\d+\.\d%)/.exec(reason)?.[1];
    expect(number, reason).toBeTruthy();
    const count = (pop.textContent ?? '').split(number!).length - 1;
    expect(count).toBe(1);
    expect(within(pop).queryByTestId('advisor-estimate')).toBeNull();
  });
});
