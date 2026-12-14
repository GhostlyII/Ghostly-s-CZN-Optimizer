// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bossData } from '@/domain/teams/bosses';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { DataPage } from '@/ui/pages/DataPage';

afterEach(() => cleanup());

describe('Game data → Bosses tab', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
  });

  it('lists every boss with its face, says the attribute is the one the game recommends, and filters by mode and text', async () => {
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Bosses' }));
    const tab = screen.getByTestId('bosses-tab');
    expect(tab).toHaveTextContent(/the game recommends for the fight/);
    expect(tab).toHaveTextContent(/suggested weaknesses/);
    expect(screen.getByTestId('bosses-tab-count')).toHaveTextContent(`${bossData.bosses.length} shown`);
    const formica = screen.getByTestId('bosses-tab-1001013');
    expect(within(formica).getByText('Formica')).toBeInTheDocument();
    expect(formica.querySelector('img')).not.toBeNull();
    // Labels say Sortie, never Assault (the game's own story text may use the plain word).
    const labels = [...tab.querySelectorAll('button, td.nowrap, th')].map((e) => e.textContent).join(' ');
    expect(labels).toMatch(/Full-Scale Offensive/);
    expect(labels).not.toMatch(/assault/i);
    await userEvent.click(screen.getByTestId('bosses-tab-mode-sortie'));
    const sortieCount = Number(screen.getByTestId('bosses-tab-count').textContent!.split(' ')[0]);
    expect(sortieCount).toBeGreaterThan(0);
    expect(sortieCount).toBeLessThan(bossData.bosses.length);
    await userEvent.type(screen.getByTestId('bosses-tab-search'), 'zzzz-nothing');
    expect(screen.getByTestId('bosses-tab-count')).toHaveTextContent('0 shown');
  });
});
