// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { CharacterStrip } from '@/ui/components/CharacterStrip';
import { FoldRow } from '@/ui/components/FoldRow';

beforeEach(async () => {
  localStorage.clear();
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

describe('Character strip', () => {
  it('lists owned characters, favourites first, highlights the current one and switches on click', async () => {
    const user = userEvent.setup();
    const gd = useApp.getState().gd;
    const [a, b, c] = [...gd.characters].sort((x, y) => x.name.localeCompare(y.name));
    act(() => {
      useApp.getState().updateCharacter(a.id, { owned: true });
      useApp.getState().updateCharacter(b.id, { owned: true });
      useApp.getState().updateCharacter(c.id, { owned: true, favorite: true });
    });
    const onSelect = vi.fn();
    render(<CharacterStrip characterId={b.id} onSelect={onSelect} />);
    const items = within(screen.getByTestId('char-strip-list')).getAllByRole('button');
    expect(items.map((i) => i.getAttribute('aria-label'))).toEqual([c.name, a.name, b.name]);
    expect(screen.getByTestId(`char-strip-${b.id}`)).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByTestId(`char-strip-${gd.characters.find((x) => ![a.id, b.id, c.id].includes(x.id))!.id}`)).toBeNull();
    await user.click(screen.getByTestId(`char-strip-${a.id}`));
    expect(onSelect).toHaveBeenCalledWith(a.id);
  });

  it('Right arrow moves the focus to the next character', async () => {
    const user = userEvent.setup();
    const gd = useApp.getState().gd;
    const [a, b] = [...gd.characters].sort((x, y) => x.name.localeCompare(y.name));
    act(() => {
      useApp.getState().updateCharacter(a.id, { owned: true });
      useApp.getState().updateCharacter(b.id, { owned: true });
    });
    render(<CharacterStrip characterId={a.id} onSelect={() => undefined} />);
    screen.getByTestId(`char-strip-${a.id}`).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId(`char-strip-${b.id}`)).toHaveFocus();
  });

  it('All characters opens a grid (owned first, unowned on request), searches and closes with Esc', async () => {
    const user = userEvent.setup();
    const gd = useApp.getState().gd;
    const first = gd.characters[0];
    act(() => useApp.getState().updateCharacter(first.id, { owned: true }));
    const onSelect = vi.fn();
    render(<CharacterStrip characterId={first.id} onSelect={onSelect} />);
    await user.click(screen.getByTestId('char-strip-all'));
    const grid = screen.getByTestId('char-strip-grid');
    expect(within(grid).getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByTestId('char-strip-unowned'));
    expect(within(grid).getAllByRole('button').length).toBe(gd.characters.length);
    expect(within(grid).getAllByRole('button')[0]).toHaveAttribute('data-testid', `char-strip-tile-${first.id}`);
    await user.type(screen.getByTestId('char-strip-search'), first.name);
    expect(within(grid).getAllByRole('button').length).toBeLessThan(gd.characters.length);
    await user.click(screen.getByTestId(`char-strip-tile-${first.id}`));
    expect(onSelect).toHaveBeenCalledWith(first.id);
    expect(screen.queryByTestId('char-strip-overlay')).toBeNull();
    await user.click(screen.getByTestId('char-strip-all'));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('char-strip-overlay')).toBeNull();
  });
});

describe('Foldable row', () => {
  it('folds with the arrow and remembers the choice per row', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<FoldRow id="test.row" title="Row"><span data-testid="inner">x</span></FoldRow>);
    const head = screen.getByTestId('fold-test.row-toggle');
    expect(head).toHaveAttribute('aria-expanded', 'true');
    await user.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('inner').parentElement).toHaveAttribute('hidden');
    unmount();
    render(<FoldRow id="test.row" title="Row"><span data-testid="inner">x</span></FoldRow>);
    expect(screen.getByTestId('fold-test.row-toggle')).toHaveAttribute('aria-expanded', 'false');
    render(<FoldRow id="test.other" title="Other"><span>y</span></FoldRow>);
    expect(screen.getByTestId('fold-test.other-toggle')).toHaveAttribute('aria-expanded', 'true');
  });
});
