// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { kitOf, pickerCards } from '@/domain/relics/kit';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { CharacterPage } from '@/ui/pages/CharacterPage';

/** 5.0.131 (the owner, 2026-11-28): "implement the cards being visible in the character Open page" - a Cards tab. */
const gd = bundledGameData();

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

const open = async (id: string) => {
  act(() => useUi.getState().go('character', { characterId: id }));
  render(<CharacterPage />);
  await userEvent.click(screen.getByTestId('tab-cards'));
};

describe('5.0.131 Cards tab', () => {
  it("shows every card of Adelheid's kit in the picker's groups, the main card marked", async () => {
    await open('adelheid');
    const root = screen.getByTestId('character-cards');
    const tiles = within(root).getAllByTestId(/^character-card-c_/);
    expect(tiles).toHaveLength(pickerCards(kitOf('adelheid')).length);
    for (const g of ['starting', 'unique', 'ego', 'created']) expect(screen.getByTestId(`character-cards-${g}`)).toBeInTheDocument();
    expect(screen.getByTestId('character-card-c_1055_uni3').textContent).toMatch(/Main card/);
    expect(screen.getByTestId('character-card-c_1055_srt2').textContent).toMatch(/x2 in the deck/);
  });

  it('an epiphany picked here shows its text and is saved for Relics compare too', async () => {
    await open('adelheid');
    const tile = screen.getByTestId('character-card-c_1055_uni3');
    await userEvent.click(within(tile).getByTestId('character-card-epiphany-c_1055_uni3-2'));
    expect(useApp.getState().account.characters.adelheid.epiphanies).toEqual({ c_1055_uni3: 2 });
    const ep2 = kitOf('adelheid').find((c) => c.of === 'c_1055_uni3' && c.epiphany === 2)!;
    expect(within(tile).getByTestId('character-card-text').textContent).toBe(ep2.text);
  });

  it('keywords in card text have the game description on hover', async () => {
    await open('veronica');
    const kws = within(screen.getByTestId('character-cards')).queryAllByTestId('relic-keyword');
    expect(kws.length).toBeGreaterThan(0);
    expect(kws.every((k) => (k.getAttribute('title') ?? '').includes(': '))).toBe(true);
  });

  it('every character opens a Cards tab with all of its cards', async () => {
    for (const id of ['nia', 'rossweisse', 'cassius', 'nine']) {
      cleanup();
      await open(id);
      expect(within(screen.getByTestId('character-cards')).getAllByTestId(/^character-card-c_/)).toHaveLength(pickerCards(kitOf(id)).length);
    }
  });
});

describe('5.0.131 Cards tab review fixes', () => {
  it('the cost / type line follows the picked epiphany', async () => {
    const kit = kitOf('nia');
    const base = kit.find((c) => c.role !== 'epiphany' && kit.some((e) => e.of === c.id && e.role === 'epiphany' && e.cost !== c.cost))!;
    const ep = kit.find((e) => e.of === base.id && e.role === 'epiphany' && e.cost !== base.cost)!;
    await open('nia');
    const tile = screen.getByTestId(`character-card-${base.id}`);
    await userEvent.click(within(tile).getByTestId(`character-card-epiphany-${base.id}-${ep.epiphany}`));
    expect(tile.textContent).toMatch(new RegExp(`${ep.cost === -1 ? 'X' : ep.cost} cost`));
  });

  it('epiphany buttons have names a screen reader can say', async () => {
    await open('adelheid');
    const group = within(screen.getByTestId('character-card-c_1055_uni3')).getByRole('group');
    expect(group.getAttribute('aria-label')).toBe('Epiphany for Truth Behind A Story');
    expect(within(group).getByRole('button', { name: 'Base card' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Epiphany 3' })).toBeInTheDocument();
  });
});
