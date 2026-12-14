// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickSearch, searchValue } from '../helpers/searchSelect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { relicData } from '@/domain/relics/relics';
import { RelicsPage } from '@/ui/pages/RelicsPage';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('FX-R1 relic worlds', () => {
  it('Wings of Light (eq_p_dll_005) is tagged chaos_10 in the data', () => {
    const w = relicData.items.find((i) => i.id === 'eq_p_dll_005')!;
    expect(w.name).toBe('Wings of Light');
    expect(w.chaosWorlds).toContain('chaos_10');
  });

  it('the Celestial Bulwark world filter lists Wings of Light', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    const sel = screen.getByTestId('relic-world');
    await pickSearch(sel, 'chaos_10');
    expect(searchValue(sel)).toBe('chaos_10');
    await user.type(screen.getByTestId('relic-search'), 'Wings of Light');
    expect(screen.getByTestId('relic-eq_p_dll_005')).toHaveTextContent('Wings of Light');
  });
});
