// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SearchSelect } from '@/ui/components/SearchSelect';
import { restorePortrait } from '@/ui/components/PortraitPicker';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
];

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  delete (window as { czno?: unknown }).czno;
});

describe('searchable dropdown behavior like a native select', () => {
  it('choosing the value already shown does not report a change', async () => {
    const onChange = vi.fn();
    render(<SearchSelect options={options} value="a" onChange={onChange} testId="s" ariaLabel="Pick" />);
    await userEvent.click(screen.getByTestId('s'));
    await userEvent.click(screen.getByRole('option', { name: 'Alpha' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('s'));
    await userEvent.click(screen.getByRole('option', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('an action menu with no current value opens with nothing highlighted, so Enter runs nothing', async () => {
    const onChange = vi.fn();
    render(<SearchSelect options={options} value="" onChange={onChange} testId="s" ariaLabel="Pick" />);
    const input = screen.getByTestId('s');
    await userEvent.click(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('a');
  });
});

describe('Restore Default Picture', () => {
  it('removes the picture and its saved framing, in the one shared function', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const id = useApp.getState().gd.characters[0].id;
    useApp.getState().updateSettings({ showcaseFraming: { [id]: { x: 1, y: 2, zoom: 1.5 } as never, other: { x: 0, y: 0, zoom: 1 } as never } });
    const remove = vi.fn(async () => ({ ok: true }));
    (window as { czno?: unknown }).czno = { portraits: { remove, list: vi.fn(async () => ({})) } };
    await restorePortrait(id);
    expect(remove).toHaveBeenCalledWith(id);
    const framing = useApp.getState().account.settings.showcaseFraming ?? {};
    expect(framing[id]).toBeUndefined();
    expect(framing.other).toBeDefined();
  });

  it('keeps the framing when the picture could not be removed', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const id = useApp.getState().gd.characters[0].id;
    useApp.getState().updateSettings({ showcaseFraming: { [id]: { x: 1, y: 2, zoom: 1.5 } as never } });
    (window as { czno?: unknown }).czno = { portraits: { remove: vi.fn(async () => ({ ok: false })), list: vi.fn(async () => ({})) } };
    await restorePortrait(id);
    expect(useApp.getState().account.settings.showcaseFraming?.[id]).toBeDefined();
  });
});
