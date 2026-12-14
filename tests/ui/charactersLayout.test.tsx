// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { CharactersPage } from '@/ui/pages/CharactersPage';

const gd = bundledGameData();
beforeEach(() => {
  localStorage.setItem('czno.charactersView', 'list');
  act(() => useApp.setState({ gd, account: emptyAccount() }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Characters list page layout (run 3, 2026-11-22: "cramped, could be organised better")', () => {
  it('groups the filters in labelled rows (Faction, Class, Rarity)', () => {
    render(<CharactersPage />);
    const filters = document.querySelector('.char-filters') as HTMLElement;
    expect(filters).toBeTruthy();
    for (const label of ['Attribute', 'Class', 'Rarity']) expect(within(filters).getByText(label)).toBeInTheDocument();
    expect(within(filters).getByTestId('char-search')).toBeInTheDocument();
    expect(within(filters).getByTestId('clear-char-filters')).toBeInTheDocument();
  });

  it('keeps the build actions and the picture options in two separate rows of the list toolbar, and loses no control', () => {
    render(<CharactersPage />);
    const toolbar = screen.getByTestId('list-toolbar');
    // actions row, picture row, then (2026-11-23) the "no pieces" hint and the suggested-relics strip
    const rows = toolbar.querySelectorAll(':scope > .toolbar-row');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const actions = within(rows[0] as HTMLElement);
    for (const name of [/Open/, /Optimize/, /Lock build/, /Priority by build rank/]) expect(actions.getByRole('button', { name })).toBeInTheDocument();
    // the picture options sit in a popover behind the Picture button (CH5)
    expect(screen.queryByTestId('list-picture-controls')).toBeNull();
    fireEvent.click(screen.getByTestId('list-picture-toggle'));
    const picture = within(screen.getByTestId('list-picture-controls'));
    expect(picture.getByText('Picture')).toBeInTheDocument();
    expect(picture.getByText('Your picture')).toBeInTheDocument();
    expect(picture.getByRole('button', { name: /Adjust image/ })).toBeInTheDocument();
    for (const name of ['Class', 'Standing', 'Collapse', 'Collapse 2']) expect(picture.getByRole('button', { name })).toBeInTheDocument();
    // the picture options are not in the actions row
    expect(actions.queryByRole('button', { name: /Adjust image/ })).toBeNull();
  });

  it('offers "Find the best pieces" for a character with nothing equipped, and shows the three suggested relics with pictures (CH1, CH6)', () => {
    render(<CharactersPage />);
    const toolbar = screen.getByTestId('list-toolbar');
    expect(within(toolbar).getByTestId('list-no-build')).toHaveTextContent('No pieces equipped');
    expect(within(toolbar).getByTestId('list-equip-best')).toBeInTheDocument();
    // the bare relic strip became the compact Suggested relics panel (2026-12-04): one card per slot, each with a picture or the "No good fit" empty state
    const panel = within(toolbar).getByTestId('list-suggested-relics');
    let shown = 0;
    for (const slot of ['weapon', 'armor', 'accessory']) {
      const card = within(panel).getByTestId(`advisor-slot-${slot}`);
      const pick = within(card).queryByTestId(`advisor-pick-${slot}`);
      if (pick) { expect(within(pick).getAllByTestId('relic-picture')).toHaveLength(1); shown++; }
      else { expect(within(card).getByTestId(`advisor-none-${slot}`)).toHaveTextContent('No good fit'); shown++; }
    }
    expect(shown).toBe(3);
  });

  it('keeps Reset all builds, quieter than the view controls', () => {
    render(<CharactersPage />);
    const reset = screen.getByRole('button', { name: /Reset all builds/ });
    expect(reset.className).toMatch(/ghost/);
    expect(document.querySelector('.page-head')!.contains(reset)).toBe(true);
  });
});
