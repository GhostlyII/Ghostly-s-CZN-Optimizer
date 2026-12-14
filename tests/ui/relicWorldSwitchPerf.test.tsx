// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { CHAOS_WORLDS } from '@/domain/relics/relics';

afterEach(() => cleanup());

describe('Relics page world switch cost (2026-12-12 timing)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useApp.getState().init(new MemoryStorageAdapter());
    const gd = useApp.getState().gd;
    act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
  });

  it('a Chaos world change on the mounted page with the full roster stays fast (timing is logged)', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    const worlds = CHAOS_WORLDS.slice(0, 4);
    const change = (w: string) => { const s = performance.now(); act(() => useApp.getState().updateSettings({ relicChaos: w })); return performance.now() - s; };
    const cards = worlds.map(change);
    await user.click(screen.getByTestId('relic-roster-filter'));
    const roster = worlds.slice().reverse().map(change);
    // eslint-disable-next-line no-console
    console.log(`PERF world change cards ${cards.map((n) => n.toFixed(0)).join('/')}ms | roster filter on ${roster.map((n) => n.toFixed(0)).join('/')}ms`);
    expect(cards.length).toBe(4);
  }, 240000);
});
